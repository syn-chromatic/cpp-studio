"use strict";
// Compiler worker: loads the real Clang/LLD WebAssembly toolchain (@yowasp/clang) and compiles C++17.
let runClang = null;
// Precompiled headers (PCH) make live checks ~5x faster. A PCH holds exactly the file's leading
// #include <...> lines, so diagnostics are identical to compiling the whole file.
const pchCache = new Map();   // prelude -> { bytes, header }
const pchFailed = new Set();
const PCH_MAX_BYTES = 80 * 1024 * 1024;
const BASE_FLAGS = ["--target=wasm32-wasip1", "-std=c++17", "-Wall", "-Wextra", "-fno-exceptions", "-Iinc"];
// libc++ has no <bits/stdc++.h> (a GCC-only header many students use), so provide one
const STDCXX_SHIM = ["cassert","cctype","cerrno","cfloat","climits","clocale","cmath","cstddef","cstdint","cstdio","cstdlib","cstring","ctime","cwchar",
    "algorithm","array","bitset","chrono","complex","deque","functional","initializer_list","iomanip","ios","iosfwd","iostream","istream","iterator",
    "limits","list","map","memory","numeric","optional","ostream","queue","random","ratio","set","sstream","stack","string","string_view","tuple",
    "type_traits","unordered_map","unordered_set","utility","valarray","variant","vector","fstream","any","cinttypes","numeric"].map((h) => "#include <" + h + ">").join("\n") + "\n";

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
    const done = (ok, extra) => self.postMessage(Object.assign({ type: "pchReady", prelude: m.prelude, ok }, extra || {}));
    if (!runClang || !m.prelude || pchCache.has(m.prelude) || pchFailed.has(m.prelude)) return done(pchCache.has(m.prelude));
    const t0 = Date.now();
    try {
        const out = await runClang(["clang++", ...BASE_FLAGS, "-x", "c++-header", "pch.h", "-o", "pch.pch"], { "pch.h": m.prelude, inc: { bits: { "stdc++.h": STDCXX_SHIM } } }, { stderr: () => {}, stdout: () => {} });
        const bytes = out && out["pch.pch"];
        if (!(bytes instanceof Uint8Array) || bytes.length > PCH_MAX_BYTES) throw new Error("PCH unusable");
        if (pchCache.size >= 3) pchCache.delete(pchCache.keys().next().value);
        pchCache.set(m.prelude, { bytes, header: m.prelude });
        done(true, { ms: Date.now() - t0, size: bytes.length });
    } catch (_) {
        pchFailed.add(m.prelude);
        done(false);
    }
}

async function compile(m) {
    const reply = (obj, transfer) => self.postMessage(Object.assign({ type: "compiled", id: m.id }, obj), transfer || []);
    if (!runClang) return reply({ ok: false, internal: true, stderr: "Compiler is not loaded." });
    const complete = m.mode === "complete";
    const check = m.mode === "check" || complete;
    const dec = new TextDecoder(), decOut = new TextDecoder();
    let stderr = "", stdout = "";
    const prelude = check && m.usePch ? extractPrelude(m.code) : "";
    const entry = prelude ? pchCache.get(prelude) : null;
    const pchState = !prelude ? "none" : entry ? "used" : pchFailed.has(prelude) ? "none" : "missing";
    const args = ["clang++", ...BASE_FLAGS];
    const files = Object.assign({ inc: { bits: { "stdc++.h": STDCXX_SHIM } } }, m.extra || {}, { [m.file]: m.code }); // other Studio files, so #include "x.cpp" works
    if (check) {
        args.push("-fsyntax-only");
        if (entry) { args.push("-include-pch", "pch.pch"); files["pch.pch"] = entry.bytes; files["pch.h"] = entry.header; }
        if (complete) args.push("-Xclang", "-code-completion-at=" + m.file + ":" + m.line + ":" + m.col);
    } else {
        args.push("-O2", "-Wl,-z,stack-size=8388608");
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
            pchCache.delete(prelude);
            pchFailed.add(prelude);
            return compile(Object.assign({}, m, { usePch: false }));
        }
        // The toolchain throws an "Exit" error for ordinary compile errors; anything else is an internal failure
        const isExit = !!e && ((e.constructor && e.constructor.name === "Exit") || typeof e.code === "number");
        reply({ ok: false, internal: !isExit, stderr: stderr || String((e && e.message) || e), pch: pchState, prelude });
    }
}
    
