"use strict";
// Hovering a function call shows what it takes: every way to call it (overloads), from Clang's own
// code completion (the same request the suggestion list uses), so it knows the standard library,
// your own functions and your other Studio files. The popup itself is drawn in diagnostics-ui.js.

const SH_NOT_CALLS = new Set(["if", "for", "while", "switch", "return", "sizeof", "catch", "alignof", "alignas",
    "decltype", "static_assert", "typeid", "noexcept", "new", "delete", "throw", "and", "or", "not", "case", "do", "else"]);

// line starts of the code on screen, cached per text
let shLines = { v: null, starts: [] };
function shLineStarts(v) {
    if (shLines.v !== v) {
        const starts = [0];
        for (let i = v.indexOf("\n"); i >= 0; i = v.indexOf("\n", i + 1)) starts.push(i + 1);
        shLines = { v, starts };
    }
    return shLines.starts;
}

// the function name under the mouse, if it's being called: {word, start, objName, objStart, owner}
function functionAtPoint(clientX, clientY) {
    const rect = el.codeTextarea.getBoundingClientRect();
    const x = clientX - rect.left - 12, y = clientY - rect.top - 12;
    if (x < 0 || y < 0) return null;
    const v = el.codeTextarea.value, starts = shLineStarts(v);
    const line = Math.floor(y / 22), col = Math.floor(x / getCharWidth());
    if (line >= starts.length) return null;
    const ls = starts[line], le = line + 1 < starts.length ? starts[line + 1] - 1 : v.length;
    const idx = ls + col;
    if (idx >= le || !/\w/.test(v[idx])) return null;
    let s = idx, e = idx;
    while (s > ls && /\w/.test(v[s - 1])) s--;
    while (e < le && /\w/.test(v[e])) e++;
    const word = v.slice(s, e);
    if (/^\d/.test(word) || SH_NOT_CALLS.has(word)) return null;
    const lineText = v.slice(ls, le), pre = v.slice(ls, s);
    if (/^\s*#/.test(lineText) || pre.includes("//") || (pre.split('"').length - 1) % 2 === 1) return null; // directive, comment, string
    let k = e;
    while (v[k] === " " || v[k] === "\t") k++;
    if (v[k] !== "(" && !(v[k] === "<" && /^<[^;(){}]*>\s*\(/.test(v.slice(k, k + 160)))) return null; // not a call
    const before = v.slice(Math.max(0, s - 200), s);
    let m, objName = "", objStart = -1, owner = "";
    if ((m = /(\w+)\s*(?:\.|->)\s*$/.exec(before))) { objName = m[1]; objStart = s - m[0].length; }
    else if ((m = /((?:\w+\s*::\s*)+)$/.exec(before))) owner = m[1].replace(/\s+/g, "").replace(/::$/, "");
    return { word, start: s, objName, objStart, owner };
}

const shClean = (t) => t.replace(/std::__\w+::/g, "std::").replace(/\b__(\w)/g, "$1").replace(/\b_([A-Z]\w*)/g, "$1");

// one signature from Clang's completion pattern, as HTML
function signatureHtml(pat) {
    let ret = "";
    const r = /^\[#(.*?)#\]/.exec(pat);
    if (r) { ret = r[1]; pat = pat.slice(r[0].length); }
    const open = pat.indexOf("(");
    const name = pat.slice(0, open).replace(/<.*$/, "");
    let html = (ret ? `<span class="sg-ret">${escapeHtml(shClean(ret))}</span> ` : "") + `<span class="sg-name">${escapeHtml(name)}</span>`;
    const rest = pat.slice(open);
    for (let i = 0; i < rest.length;) {
        const two = rest.slice(i, i + 2);
        if (two === "<#" || two === "[#") {
            const end = rest.indexOf(two === "<#" ? "#>" : "#]", i + 2);
            if (end < 0) { html += escapeHtml(rest.slice(i)); break; }
            const t = shClean(rest.slice(i + 2, end));
            if (two === "[#") html += `<span class="sg-ret">${escapeHtml(t)}</span>`;
            else {
                const pm = /^(.*?[\s&*])([A-Za-z_]\w*)$/.exec(t);
                html += pm ? `<span class="sg-type">${escapeHtml(pm[1])}</span>${escapeHtml(pm[2])}` : `<span class="sg-type">${escapeHtml(t)}</span>`;
            }
            i = end + 2;
        } else if (two === "{#") { html += `<span class="sg-opt">[`; i += 2; }
        else if (two === "#}") { html += `]</span>`; i += 2; }
        else { html += escapeHtml(rest[i]); i++; }
    }
    return html;
}

function parseSignatures(out, word) {
    const list = [], seen = new Set();
    out.split("\n").forEach((line) => {
        const m = /^COMPLETION: (\S+) : (.*)$/.exec(line);
        if (!m || m[1] !== word) return;
        const pat = m[2];
        if (!/\(/.test(pat.replace(/^\[#.*?#\]/, ""))) return;
        if (seen.has(pat)) return;
        seen.add(pat);
        list.push(signatureHtml(pat));
    });
    return list;
}

// the declared type of a variable, from a completion list: "std::vector<int>"
function variableTypeOf(out, name) {
    for (const line of out.split("\n")) {
        const m = /^COMPLETION: (\S+) : \[#(.*?)#\](\S+)$/.exec(line);
        if (m && m[1] === name && m[3] === name) return shClean(m[2]).replace(/^const\s+/, "").replace(/\s*(?:&&|&|\*)\s*$/, "").trim();
    }
    return "";
}

function shPos(code, index) {
    const before = code.slice(0, index), nl = before.lastIndexOf("\n");
    return { line: (before.match(/\n/g) || []).length + 1, col: new TextEncoder().encode(before.slice(nl + 1)).length + 1 };
}

const shCache = new Map();
async function fetchSignatures(info) {
    const code = el.codeTextarea.value;
    const key = cppStd() + "\u0000" + activeFile + "\u0000" + info.start + "\u0000" + code;
    if (shCache.has(key)) return shCache.get(key);
    if (toolchain.state !== "ready") return null;
    const res = await compileRequest("complete", activeFile, code, shPos(code, info.start));
    if (!res || !res.ok) return null; // cancelled (e.g. by the suggestion list): not cached, the next hover asks again
    const list = parseSignatures(res.stdout || "", info.word);
    let owner = info.owner;
    if (list.length && info.objName && info.objName !== "this") {
        const r2 = await compileRequest("complete", activeFile, code, shPos(code, info.objStart));
        if (r2 && r2.ok) owner = variableTypeOf(r2.stdout || "", info.objName);
    }
    const out = { list, owner };
    shCache.set(key, out);
    if (shCache.size > 40) shCache.delete(shCache.keys().next().value);
    return out;
}
