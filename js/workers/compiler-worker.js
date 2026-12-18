"use strict";
// Compiler worker: loads the real Clang/LLD WebAssembly toolchain (@yowasp/clang) and compiles C++17.
let runClang = null;
// Precompiled headers (PCH) make live checks ~5x faster. A PCH holds exactly the file's leading
// #include <...> lines, so diagnostics are identical to compiling the whole file.
const pchCache = new Map();   // prelude -> { bytes, header }
const pchFailed = new Set();
const PCH_MAX_BYTES = 80 * 1024 * 1024;
const STDS = ["c++98", "c++03", "c++11", "c++14", "c++17", "c++20", "c++23", "c++2c"];
const stdOf = (m) => (STDS.includes(m && m.std) ? m.std : "c++17");
const flagsFor = (std) => ["--target=wasm32-wasip1", "-std=" + std, "-Wall", "-Wextra", "-fno-exceptions", "-Iinc"];
// Headers newer than the chosen standard. libc++ ships them all and leaves them empty in older
// standards, so "#include <print>" in C++17 would quietly compile; Microsoft's compiler (which the
// university judge uses) fails instead. So when YOUR file includes one, a small stand-in header with
// that name stops the build with a clear error. It only does that for an include written in your own
// file (__INCLUDE_LEVEL__ 1): the standard library's own headers include some newer ones internally
// (<string> uses <string_view> even in C++11), and those go on to the real header via #include_next.
// The header list (which standard added each header) is data/std-symbols.json's "since" table.
const STD_YEAR = { "c++98": 1998, "c++03": 2003, "c++11": 2011, "c++14": 2014, "c++17": 2017, "c++20": 2020, "c++23": 2023, "c++2c": 2026 };
const STD_NAME = { "c++98": "C++98", "c++03": "C++03", "c++11": "C++11", "c++14": "C++14", "c++17": "C++17", "c++20": "C++20", "c++23": "C++23", "c++2c": "C++26" };
let headerSince = null;
const headerSinceReady = fetch(new URL("../../data/std-symbols.json", self.location.href))
    .then((r) => (r.ok ? r.json() : null)).then((d) => { headerSince = (d && d.since) || {}; }).catch(() => { headerSince = {}; });
function newerHeaderGuards(std) {
    const year = STD_YEAR[std] || 2017, out = {};
    for (const [h, since] of Object.entries(headerSince || {})) {
        if (since <= year || !/^[a-z_]+$/.test(h)) continue;
        const nice = since === 2026 ? "C++26" : "C++" + String(since).slice(2);
        out[h] = `#if __INCLUDE_LEVEL__ == 1\n#error <${h}> is a ${nice} header and is not available in ${STD_NAME[std]}\n#else\n#include_next <${h}>\n#endif\n`;
    }
    return out;
}
const incFiles = (std) => Object.assign(newerHeaderGuards(std), { bits: { "stdc++.h": STDCXX_SHIM } });

// libc++ has no <bits/stdc++.h> (a GCC-only header many students use), so provide one.
// Like GCC's, it only includes the headers that exist in the chosen standard.
const SHIM_GROUPS = [
    [0, ["cassert","cctype","cerrno","cfloat","climits","clocale","cmath","cstddef","cstdio","cstdlib","cstring","ctime","cwchar",
         "algorithm","bitset","complex","deque","functional","iomanip","ios","iosfwd","iostream","istream","iterator","limits","list",
         "map","memory","numeric","ostream","queue","set","sstream","stack","string","utility","valarray","vector","fstream"]],
    [201103, ["array","chrono","cinttypes","cstdint","initializer_list","random","ratio","tuple","type_traits","unordered_map","unordered_set"]],
    [201703, ["any","optional","string_view","variant"]],
    [202002, ["bit","compare","concepts","format","numbers","ranges","span"]],
    [202302, ["expected","print"]]
];
const STDCXX_SHIM = SHIM_GROUPS.map(([v, hs]) => {
    const inc = hs.map((h) => "#include <" + h + ">").join("\n");
    return v ? "#if __cplusplus >= " + v + "L\n" + inc + "\n#endif" : inc;
}).join("\n") + "\n";

function extractPrelude(code) {
    const inc = [];
    for (const raw of code.split("\n")) {
        const t = raw.trim();
        if (t === "" || t.startsWith("//")) continue;
        if (/^#\s*include\s*<[^>\n]+>\s*(\/\/.*)?$/.test(t)) { inc.push(t.replace(/\s*\/\/.*$/, "")); continue; }
        break;
    }
    return inc.length ? inc.join("\n") + "\n" : "";
}

// Jobs run one at a time. A completion request goes to the front of the waiting line (only the newest one is kept),
// so suggestions never wait behind background error checks.
let jobs = [], pumping = false;
self.onmessage = (e) => {
    const m = e.data;
    if (m.type === "compile" && m.mode === "complete") {
        jobs = jobs.filter((j) => {
            if (j.type === "compile" && j.mode === "complete") { self.postMessage({ type: "compiled", id: j.id, ok: false, cancelled: true }); return false; }
            return true;
        });
        jobs.unshift(m);
    } else jobs.push(m);
    pump();
};
async function pump() {
    if (pumping) return;
    pumping = true;
    while (jobs.length) {
        const m = jobs.shift();
        try { await (m.type === "load" ? load(m) : m.type === "compile" ? compile(m) : m.type === "buildPch" ? buildPch(m) : null); }
        catch (err) { self.postMessage({ type: "workerError", message: String((err && err.message) || err) }); }
    }
    pumping = false;
}

async function load(m) {
    let loaded = 0, lastPost = 0, fromCache = false;
    const post = (force) => {
        const now = Date.now();
        if (force || now - lastPost > 120) {
            lastPost = now;
            self.postMessage({ type: "progress", loaded, cached: fromCache });
        }
    };
    let cache = null;
    try { if (self.caches) cache = await caches.open("cpp17-studio-clang-" + m.version); } catch (_) {}

    const origFetch = self.fetch.bind(self);
    const track = (resp) => {
        if (!resp.body) return resp;
        const reader = resp.body.getReader();
        const stream = new ReadableStream({
            async pull(controller) {
                const r = await reader.read();
                if (r.done) { post(true); controller.close(); return; }
                loaded += r.value.byteLength;
                post(false);
                controller.enqueue(r.value);
            },
            cancel(reason) { return reader.cancel(reason); }
        });
        return new Response(stream, { status: resp.status, statusText: resp.statusText, headers: resp.headers });
    };
    // The toolchain fetches its own .wasm files while it is imported; wrap fetch to report real byte progress
    // and keep a copy in Cache Storage so later visits do not download ~99 MB again.
    self.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : ((input && input.url) || String(input));
        if (!url.startsWith(m.base)) return origFetch(input, init);
        if (cache) {
            try { const hit = await cache.match(url); if (hit) { fromCache = true; return track(hit); } } catch (_) {}
        }
        const resp = await origFetch(input, init);
        if (!resp.ok) throw new Error("HTTP " + resp.status + " while fetching " + url);
        if (cache && resp.body) {
            const parts = resp.body.tee();
            const meta = { status: resp.status, statusText: resp.statusText, headers: resp.headers };
            cache.put(url, new Response(parts[1], meta)).catch(() => {});
            return track(new Response(parts[0], meta));
        }
        return track(resp);
    };

    try {
        post(true);
        // "?attempt=N": a failed module evaluation is cached per URL, so retries need a fresh URL
        const mod = await import(m.base + "bundle.js?attempt=" + m.attempt);
        if (!mod || typeof mod.runClang !== "function") throw new Error("runClang export not found in toolchain module");
        // The toolchain fetches its .wasm modules and sysroot lazily on the first run, so do a tiny real
        // compile now (with the fetch wrapper still active) to download, cache and start everything.
        await mod.runClang(
            ["clang++", "--target=wasm32-wasip1", "-std=c++17", "-fsyntax-only", "warmup.cpp"],
            { "warmup.cpp": "#include <iostream>\nint main() { std::cout << 1; }\n" },
            { stderr: () => {}, stdout: () => {} }
        );
        runClang = mod.runClang;
        self.postMessage({ type: "loaded" });
    } catch (err) {
        self.postMessage({ type: "loadError", message: String((err && err.message) || err) });
    } finally {
        self.fetch = origFetch;
    }
}

async function buildPch(m) {
    await headerSinceReady;
    const done = (ok, extra) => self.postMessage(Object.assign({ type: "pchReady", prelude: m.prelude, ok }, extra || {}));
    const std = stdOf(m), key = std + "\n" + m.prelude;   // one PCH per standard
    if (!runClang || !m.prelude || pchCache.has(key) || pchFailed.has(key)) return done(pchCache.has(key));
    const t0 = Date.now();
    try {
        const out = await runClang(["clang++", ...flagsFor(std), "-x", "c++-header", "pch.h", "-o", "pch.pch"], { "pch.h": m.prelude, inc: incFiles(std) }, { stderr: () => {}, stdout: () => {} });
        const bytes = out && out["pch.pch"];
        if (!(bytes instanceof Uint8Array) || bytes.length > PCH_MAX_BYTES) throw new Error("PCH unusable");
        if (pchCache.size >= 3) pchCache.delete(pchCache.keys().next().value);
        pchCache.set(key, { bytes, header: m.prelude });
        done(true, { ms: Date.now() - t0, size: bytes.length });
    } catch (_) {
        pchFailed.add(key);
        done(false);
    }
}

async function compile(m) {
    await headerSinceReady;
    const reply = (obj, transfer) => self.postMessage(Object.assign({ type: "compiled", id: m.id }, obj), transfer || []);
    if (!runClang) return reply({ ok: false, internal: true, stderr: "Compiler is not loaded." });
    const complete = m.mode === "complete";
    const check = m.mode === "check" || complete;
    const dec = new TextDecoder(), decOut = new TextDecoder();
    let stderr = "", stdout = "";
    const std = stdOf(m);
    const prelude = check && m.usePch ? extractPrelude(m.code) : "";
    const pchKey = std + "\n" + prelude;
    const entry = prelude ? pchCache.get(pchKey) : null;
    const pchState = !prelude ? "none" : entry ? "used" : pchFailed.has(pchKey) ? "none" : "missing";
    const args = ["clang++", ...flagsFor(std)];
    const files = Object.assign({ inc: incFiles(std) }, m.extra || {}, { [m.file]: m.code }); // other Studio files, so #include "x.cpp" works
    if (check) {
        args.push("-fsyntax-only", "-fdiagnostics-parseable-fixits"); // fix-its: exact "replace these characters with this" lines
        if (m.allErrors) args.push("-ferror-limit=0");
        if (entry) { args.push("-include-pch", "pch.pch"); files["pch.pch"] = entry.bytes; files["pch.h"] = entry.header; }
        if (complete) args.push("-Xclang", "-code-completion-at=" + m.file + ":" + m.line + ":" + m.col);
    } else {
        args.push(["-O0", "-O1", "-O2"].includes(m.opt) ? m.opt : "-O2", "-Wl,-z,stack-size=8388608");
        if (m.maxMemoryMb) args.push("-Wl,--max-memory=" + (m.maxMemoryMb * 1024 * 1024));
    }
    args.push(m.file);
    if (!check) args.push("-o", "main.wasm");
    try {
        const out = await runClang(args, files, {
            stderr: (b) => { if (b) stderr += dec.decode(b, { stream: true }); },
            stdout: (b) => { if (b && complete) stdout += decOut.decode(b, { stream: true }); }
        });
        stderr += dec.decode();
        if (complete) return reply({ ok: true, stdout: stdout + decOut.decode() });
        if (check) return reply({ ok: true, stderr, pch: pchState, prelude });
        const wasm = out && out["main.wasm"];
        if (!(wasm instanceof Uint8Array)) return reply({ ok: false, internal: true, stderr: "Compiler finished but produced no main.wasm." });
        reply({ ok: true, stderr, wasm }, [wasm.buffer]);
    } catch (e) {
        stderr += dec.decode();
        // completion still prints its results when the (unfinished) code has errors
        if (complete) {
            stdout += decOut.decode();
            if (!stdout && entry) return compile(Object.assign({}, m, { usePch: false }));
            return reply({ ok: true, stdout });
        }
        // A PCH problem must never produce wrong results: drop it and redo the check without it
        if (check && pchState === "used" && /precompiled|PCH|AST file/i.test(stderr) && !/: error: /.test(stderr)) {
            pchCache.delete(pchKey);
            pchFailed.add(pchKey);
            return compile(Object.assign({}, m, { usePch: false }));
        }
        // The toolchain throws an "Exit" error for ordinary compile errors; anything else is an internal failure
        const isExit = !!e && ((e.constructor && e.constructor.name === "Exit") || typeof e.code === "number");
        reply({ ok: false, internal: !isExit, stderr: stderr || String((e && e.message) || e), pch: pchState, prelude });
    }
}
    
