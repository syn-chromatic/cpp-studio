"use strict";
// Missing-header check. Some standard headers here quietly bring in others (libc++'s <iostream>
// includes all of <string>), so code that forgets #include <string> still compiles in C++ Studio,
// while Microsoft Visual C++ on iRunner fails. This finds every standard name your file uses whose
// header isn't included, and reports it as an error (with a Fix that adds the include).
//
// Which names are standard is decided by Clang, not by guessing from the text:
//  - std::name is read from the code (comments and strings skipped);
//  - for names used without std::, the file is checked once more with "using namespace std;" removed
//    and each call like sort(...) written as (sort)(...), which turns off argument-dependent lookup.
//    Clang then reports exactly the standard names as undeclared; your own names still resolve.
// Each name's header comes from data/std-symbols.json (LLVM's table, the one clangd uses).

// Headers the C++ standard guarantees to include others (so <iostream> gives you <ostream>, etc.)
const HC_IMPLIES = (() => {
    const il = ["initializer_list", "compare"], io = ["ios", "iosfwd", "streambuf", "istream", "ostream"];
    const m = { iostream: io, istream: ["ios", "iosfwd", "streambuf", "ostream"], ostream: ["ios", "iosfwd", "streambuf"], ios: ["iosfwd"],
        fstream: io, sstream: io, spanstream: io, syncstream: ["ostream", "ios", "iosfwd", "streambuf"],
        stack: ["deque", ...il], queue: ["deque", "vector", ...il], utility: il, algorithm: ["initializer_list"],
        random: ["initializer_list"], valarray: ["initializer_list"] };
    for (const h of ["string", "vector", "deque", "list", "forward_list", "map", "set", "unordered_map", "unordered_set", "array", "flat_map", "flat_set", "string_view"]) m[h] = il;
    return m;
})();
// Always reachable through Visual C++'s common headers too (they all pull in <utility>, <cstddef>, ...),
// so these are never reported.
const HC_ALWAYS_HEADERS = new Set(["utility", "cstddef", "initializer_list", "iosfwd"]);
const HC_ALWAYS_NAMES = new Set(["min", "max", "size_t", "ptrdiff_t", "nullptr_t"]);

// angle-bracket includes of this file and of your own files it includes ("helper.h"), with what they imply
function providedHeaders(code, file) {
    const got = new Set(), seen = new Set([file]);
    const walk = (src) => {
        for (const mm of src.matchAll(/^\s*#\s*include\s*([<"])([^>"]+)[>"]/gm)) {
            if (mm[1] === "<") got.add(mm[2].trim());
            else if (!seen.has(mm[2]) && typeof projectBuffers === "object" && Object.prototype.hasOwnProperty.call(projectBuffers, mm[2])) { seen.add(mm[2]); walk(projectBuffers[mm[2]]); }
        }
    };
    walk(code);
    const out = new Set(got);
    const add = (h) => { for (const x of HC_IMPLIES[h] || []) if (!out.has(x)) { out.add(x); add(x); } };
    [...got].forEach(add);
    return out;
}

// the code with comments, strings and character literals blanked out (same length, same lines)
function hcMask(code) {
    return code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (t) => t.replace(/[^\n]/g, " "));
}

// The variant for the second check, with a per-line map back to the original columns.
function hcVariant(code, S) {
    const masked = hcMask(code).split("\n"), orig = code.split("\n");
    const lines = [], maps = [];
    let wraps = 0;
    for (let n = 0; n < orig.length; n++) {
        let o = orig[n];
        const mk = masked[n];
        // remove "using namespace std;" (blanked, so columns stay)
        let mline = mk;
        for (const u of mk.matchAll(/\busing\s+namespace\s+std\s*;/g)) {
            o = o.slice(0, u.index) + " ".repeat(u[0].length) + o.slice(u.index + u[0].length);
            mline = mline.slice(0, u.index) + " ".repeat(u[0].length) + mline.slice(u.index + u[0].length);
        }
        // name( -> (name)( for standard function names, not after . -> :: or "operator"
        let out = "", map = [], last = 0;
        for (const c of mline.matchAll(/\b([A-Za-z_]\w*)(\s*)\(/g)) {
            const name = c[1], at = c.index;
            if (!S.std[name] || HC_ALWAYS_NAMES.has(name)) continue;
            const before = mline.slice(0, at);
            if (/(?:\.|->|::|~)\s*$/.test(before) || /\b(?:operator|new)\s*$/.test(before) || /^\s*#/.test(mline)) continue;
            for (let i = last; i < at; i++) { map.push(i); }
            out += o.slice(last, at) + "(";
            map.push(at); // the "(" points at the name
            for (let i = at; i < at + name.length; i++) map.push(i);
            out += name + ")";
            map.push(at + name.length - 1);
            last = at + name.length;
            wraps++;
        }
        for (let i = last; i <= o.length; i++) map.push(i);
        out += o.slice(last);
        lines.push(out);
        maps.push(map);
    }
    return { code: lines.join("\n"), maps, changed: wraps > 0 || /\busing\s+namespace\s+std\s*;/.test(hcMask(code)) };
}

const HC_NAME_RX = [/use of undeclared identifier '(\w+)'/, /unknown type name '(\w+)'/, /no template named '(\w+)'(?:;|$)/];
let hcCache = { key: "", list: null };

// -> [diagnostic], or [] when nothing is missing (or the check can't run)
async function findMissingHeaders(file, code) {
    const key = cppStd() + "\u0000" + file + "\u0000" + code;
    if (hcCache.key === key) return hcCache.list;
    const S = await loadStdSymbols();
    if (!S || toolchain.state !== "ready") return [];
    const provided = providedHeaders(code, file);
    if (provided.has("bits/stdc++.h")) { hcCache = { key, list: [] }; return []; }
    const year = cppStdYear();
    const okHeader = (h) => S.available.includes(h) && (S.since[h] || 0) <= year;
    const uses = []; // {name, line, col}
    // 1) std::name
    const mlines = hcMask(code).split("\n");
    mlines.forEach((t, i) => {
        for (const mm of t.matchAll(/\bstd\s*::\s*([A-Za-z_]\w*)/g)) {
            const col = mm.index + mm[0].length - mm[1].length;
            if (/::\s*$/.test(t.slice(0, mm.index))) continue; // ::std is fine, x::std isn't ours
            uses.push({ name: mm[1], line: i + 1, col: col + 1 });
        }
    });
    // 2) names used without std:: (Clang decides which are standard)
    const v = hcVariant(code, S);
    if (v.changed) {
        const res = await compileRequest("check", file, v.code, { allErrors: true });
        if (!res || res.cancelled || res.internal) return [];
        for (const d of parseClangDiagnostics(res.stderr || "", file, v.code)) {
            if (d.severity !== "error") continue;
            let name = null;
            for (const rx of HC_NAME_RX) { const mm = rx.exec(d.message); if (mm) { name = mm[1]; break; } }
            if (!name || !S.std[name]) continue;
            const map = v.maps[d.line - 1] || [];
            const at = map[d.col - 1] !== undefined ? map[d.col - 1] : d.col - 1;
            uses.push({ name, line: d.line, col: at + 1 });
        }
    }
    // 3) which of them have no header included
    const out = [], seen = new Set();
    for (const u of uses) {
        if (HC_ALWAYS_NAMES.has(u.name)) continue;
        const hs = (S.std[u.name] || []).filter(okHeader);
        if (!hs.length || hs.some((h) => provided.has(h) || HC_ALWAYS_HEADERS.has(h))) continue;
        const k = u.line + ":" + u.col;
        if (seen.has(k)) continue;
        seen.add(k);
        const list = hs.slice(0, 3).map((h) => `<${h}>`);
        out.push({ severity: "error", line: u.line, col: u.col, len: u.name.length,
            message: `'${u.name}' is from ${list.join(" or ")}, ${list.length === 1 ? "which is" : "and neither is"} not included`,
            notes: ["It compiles here only because another header brought it in. Microsoft Visual C++ (used by iRunner) needs the header included."],
            fixits: [], source: "Header check" });
    }
    out.sort((a, b) => a.line - b.line || a.col - b.col);
    hcCache = { key, list: out };
    return out;
}

// as Clang-style lines, for the Build output when Run or Tests stop because of them
const missingHeaderText = (file, list) => list.map((d) => `${file}:${d.line}:${d.col}: error: ${d.message}`).join("\n")
    + `\n\n${list.length} missing header${list.length === 1 ? "" : "s"}: C++ Studio found ${list.length === 1 ? "it" : "them"} through other headers, but Microsoft Visual C++ (iRunner) would not.`;
