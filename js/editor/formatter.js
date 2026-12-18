"use strict";
// The Format button: the real clang-format (WebAssembly, loaded from the CDN on the first Format,
// then cached by the browser). Follows the Tab size setting. If it can't load (offline, blocked),
// a simple built-in clean-up runs instead: re-indent, trailing spaces, blank lines.

const CLANG_FORMAT_VERSION = "23.1.7";
const CLANG_FORMAT_BASE = window.CPP_STUDIO_FORMAT_BASE || `https://cdn.jsdelivr.net/npm/@wasm-fmt/clang-format@${CLANG_FORMAT_VERSION}/`;
let clangFormatLoading = null;

function loadClangFormat() {
    if (!clangFormatLoading) {
        clangFormatLoading = import(CLANG_FORMAT_BASE + "clang-format-web.js")
            .then(async (m) => { await m.default(); return m; })
            .catch((err) => { clangFormatLoading = null; throw err; });
    }
    return clangFormatLoading;
}

// The style: LLVM-like, indent = Tab size, at most one blank line, none at the start/end of a block
// or at the end of the file, no trailing spaces, #includes left in your order.
function clangFormatStyle() {
    const w = settings.tabSize === 2 ? 2 : 4;
    return JSON.stringify({
        BasedOnStyle: "LLVM", Standard: { 1998: "c++03", 2003: "c++03", 2011: "c++11", 2014: "c++14", 2017: "c++17", 2020: "c++20" }[cppStdYear()] || "Latest",
        IndentWidth: w, TabWidth: w, UseTab: "Never", ColumnLimit: 100,
        MaxEmptyLinesToKeep: 1, KeepEmptyLines: { AtStartOfBlock: false, AtStartOfFile: false, AtEndOfFile: false },
        InsertNewlineAtEOF: true, SortIncludes: "Never", BreakBeforeBraces: "Attach", PointerAlignment: "Left",
        IndentCaseLabels: true, AccessModifierOffset: -w, NamespaceIndentation: "None",
        AllowShortFunctionsOnASingleLine: "Empty", AllowShortIfStatementsOnASingleLine: "Never",
        AllowShortLoopsOnASingleLine: false, AllowShortBlocksOnASingleLine: "Never", AllowShortCaseLabelsOnASingleLine: false
    });
}

// Fallback when clang-format can't load: indentation by braces (ignoring strings and comments)
// plus the same blank-line and trailing-space rules.
function basicFormat(code) {
    const unit = indentUnit();
    const out = [];
    let depth = 0, inBlockComment = false;
    for (const raw of code.replace(/\r\n?/g, "\n").split("\n")) {
        const t = raw.trim();
        if (!t) { out.push(""); continue; }
        // count braces outside strings, chars and comments
        let opens = 0, closes = 0, leadingCloses = 0, seenCode = false;
        for (let i = 0; i < t.length; i++) {
            const c = t[i], n = t[i + 1];
            if (inBlockComment) { if (c === "*" && n === "/") { inBlockComment = false; i++; } continue; }
            if (c === "/" && n === "/") break;
            if (c === "/" && n === "*") { inBlockComment = true; i++; continue; }
            if (c === '"' || c === "'") { for (i++; i < t.length && t[i] !== c; i++) if (t[i] === "\\") i++; seenCode = true; continue; }
            if (c === "{") { opens++; seenCode = true; }
            else if (c === "}") { if (!seenCode) leadingCloses++; else closes++; }
            else if (c !== " " && c !== "\t") seenCode = true;
        }
        depth = Math.max(0, depth - leadingCloses);
        out.push(t.startsWith("#") ? t : unit.repeat(depth) + t);
        depth = Math.max(0, depth + opens - closes);
    }
    // blank lines: at most one in a row, none right after "{" or right before "}", none at the ends
    const res = [];
    for (const line of out) {
        if (line === "") {
            const prev = res[res.length - 1];
            if (prev === undefined || prev === "" || /\{\s*$/.test(prev)) continue;
        } else if (/^\s*\}/.test(line)) {
            while (res.length && res[res.length - 1] === "") res.pop();
        }
        res.push(line);
    }
    while (res.length && res[res.length - 1] === "") res.pop();
    return res.join("\n") + "\n";
}

function applyFormatted(formatted, how) {
    const ta = el.codeTextarea, old = ta.value;
    if (formatted === old) { showToast("Already formatted", "info"); return; }
    // keep the caret on the same line number, at the start of its code
    const line = old.slice(0, ta.selectionStart).split("\n").length - 1;
    const lines = formatted.split("\n");
    const li = Math.min(line, lines.length - 1);
    let pos = 0;
    for (let i = 0; i < li; i++) pos += lines[i].length + 1;
    pos += lines[li].length - lines[li].trimStart().length;
    edit(0, old.length, formatted, pos, pos, true);
    showToast(how, "info");
}

function formatCode() {
    const code = el.codeTextarea.value;
    const firstTime = !clangFormatLoading;
    if (firstTime) showToast("Loading the formatter (about 3 MB, first time only)…", "info");
    loadClangFormat()
        .then((m) => {
            if (el.codeTextarea.value !== code) return; // the code changed while loading: press Format again
            applyFormatted(m.format(code, "main.cpp", clangFormatStyle()), "Formatted with clang-format");
        })
        .catch(() => {
            if (el.codeTextarea.value !== code) return;
            applyFormatted(basicFormat(code), "Formatted (basic: clang-format couldn't load)");
        });
}
