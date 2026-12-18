"use strict";
// Quick fixes for Clang's errors, offered as buttons (never applied by themselves):
//  - "Add #include <iostream>" for standard names, from LLVM's curated name -> header table
//    (data/std-symbols.json, the same data clangd's include fixer uses), limited to the headers this
//    compiler has and that exist in the chosen C++ standard;
//  - Clang's own fix-its (a missing ;, . -> ->, choices from its notes), worded by a curated table.
// "Fix all" only applies fixes that are certain: unambiguous includes, and Clang fixes that are the
// first error on their line and not a "did you mean" guess. Everything else waits for a click.

let stdSymbols = null, stdSymbolsLoading = null;
function loadStdSymbols() {
    if (!stdSymbolsLoading) {
        stdSymbolsLoading = fetch("data/std-symbols.json")
            .then((r) => (r.ok ? r.json() : null)).catch(() => null)
            .then((d) => { stdSymbols = d; return d; });
    }
    return stdSymbolsLoading;
}

let quickFixes = [];         // current fixes for the code on screen
let quickFixesFor = "";      // checkKeyNow() they were made for
let qfOpen = false;          // the bar's list is open

const QF_NAME_RX = [
    [/^'(\w+)' is from <[^>]+>(?: or <[^>]+>)*, (?:which is|and neither is) not included/, "std"],
    [/no (?:member|template) named '(\w+)' in namespace 'std'/, "std"],
    [/(?:implicit instantiation of undefined template|variable has incomplete type|incomplete type) '(?:const )?std::(\w+)/, "std"],
    [/no template named '(\w+)'(?:;|$)/, "bare"],
    [/use of undeclared identifier '(\w+)'/, "bare"],
    [/unknown type name '(\w+)'/, "bare"]
];

// which standard name an error is about: {name, ns: "std" | "bare"} or null
function missingNameOf(d, lines) {
    if (d.severity !== "error") return null;
    for (const [rx, ns] of QF_NAME_RX) {
        const m = rx.exec(d.message);
        if (!m) continue;
        if (m[1] === "std" && ns === "bare") {   // no standard header at all: read the name after "std::" in the code
            const t = (lines[d.line - 1] || "").slice(d.col - 1);
            const q = /^std\s*::\s*(\w+)/.exec(t);
            return q ? { name: q[1], ns: "std" } : null;
        }
        return { name: m[1], ns };
    }
    return null;
}

function includedHeaders(code) {
    const set = new Set();
    for (const m of code.matchAll(/^\s*#\s*include\s*<([^>\s]+)>/gm)) set.add(m[1]);
    return set;
}

// byte column (Clang) -> string index on that line
function lineColToIndex(lines, starts, line, byteCol) {
    const text = lines[line - 1];
    if (text === undefined) return -1;
    let bytes = 0, i = 0;
    while (i < text.length && bytes < byteCol - 1) {
        const cp = text.codePointAt(i);
        bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
        i += cp > 0xffff ? 2 : 1;
    }
    return starts[line - 1] + i;
}

// where new #include lines go: after the includes at the top (or after the first comments)
function includeInsertPoint(code) {
    const lines = code.split("\n");
    let pos = 0, after = 0, inBlock = false;
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        const end = pos + lines[i].length + 1;
        if (inBlock) { if (t.includes("*/")) inBlock = false; after = Math.max(after, end); pos = end; continue; }
        if (/^#\s*include\b/.test(t) || /^#\s*pragma\s+once/.test(t)) { after = end; pos = end; continue; }
        if (t === "" || t.startsWith("//")) { pos = end; continue; }
        if (t.startsWith("/*")) { if (!t.includes("*/")) inBlock = true; after = Math.max(after, end); pos = end; continue; }
        break;
    }
    return Math.min(after, code.length);
}

// ---- Wording. Every sentence below is written out in full; only code pieces (names, headers,
// the exact text an edit inserts) are filled in, always inside <code>. A curated line is used only
// when the edit Clang proposes is exactly the one the line describes; anything else falls back to
// Clang's own message plus a plain description of the edit, so the text can't contradict the fix.
const qc = (t) => `<code>${escapeHtml(t.length > 40 ? t.slice(0, 39) + "…" : t)}</code>`;
function listNames(names) {
    const c = names.map(qc);
    return c.length === 1 ? c[0] : c.slice(0, -1).join(", ") + " and " + c[c.length - 1];
}

// what one fix-it does: {kind: "insert"|"remove"|"replace"|"multi", old, text}
function editInfo(edits, code, lines, starts) {
    if (edits.length !== 1) return { kind: "multi", old: "", text: "", count: edits.length };
    const e = edits[0];
    const a = lineColToIndex(lines, starts, e.l1, e.c1), b = lineColToIndex(lines, starts, e.l2, e.c2);
    const old = a >= 0 && b >= a ? code.slice(a, b) : "";
    if (!old) return { kind: "insert", old: "", text: e.text };
    if (!e.text) return { kind: "remove", old, text: "" };
    return { kind: "replace", old, text: e.text };
}
// plain wording for an edit: short (list), verb phrase (popup / explanation)
function editWords(info) {
    const blank = (t) => !t.trim();
    if (info.kind === "insert") return blank(info.text) ? { short: "insert a space", act: "inserts a space" }
        : { short: `insert ${info.text.trim()}`, act: `inserts ${qc(info.text.trim())}` };
    if (info.kind === "remove") return blank(info.old) ? { short: "remove a space", act: "removes a space" }
        : { short: `remove ${info.old.trim()}`, act: `removes ${qc(info.old.trim())}` };
    if (info.kind === "replace") return { short: `change ${info.old.trim()} to ${info.text.trim()}`, act: `changes ${qc(info.old.trim())} to ${qc(info.text.trim())}` };
    return { short: `${info.count} small edits`, act: `makes ${info.count} small edits on this line` };
}

// Clang fix-its students hit most. rx: Clang's message; ok(info, m): the edit must be exactly this.
const QF_CLANG = [
    { rx: /^expected '([;,:()[\]{}])'/, ok: (i, m) => i.kind === "insert" && i.text.trim() === m[1],
        short: (m) => `missing ${m[1]}`, act: (m) => `adds the missing ${qc(m[1])}`,
        explain: (m) => `Adds the ${qc(m[1])} that Clang expects at this spot.` },
    { rx: /^(?:extra ';'|unexpected ';' before)/, ok: (i) => i.kind === "remove" && i.old.trim() === ";",
        short: () => "extra ;", act: () => `removes the extra ${qc(";")}`,
        explain: () => `Removes a ${qc(";")} that doesn't belong here.` },
    { rx: /is a pointer; (?:did you mean|maybe you meant) to use '->'/, ok: (i) => i.kind === "replace" && i.old === "." && i.text === "->",
        short: () => "use ->", act: () => `changes ${qc(".")} to ${qc("->")}`,
        explain: () => `This is a pointer, so use ${qc("->")} to reach its members. A ${qc(".")} only works on objects.` },
    { rx: /is not a pointer; (?:did you mean|maybe you meant) to use '\.'/, ok: (i) => i.kind === "replace" && i.old === "->" && i.text === ".",
        short: () => "use .", act: () => `changes ${qc("->")} to ${qc(".")}`,
        explain: () => `This is an object, not a pointer, so use ${qc(".")} to reach its members. ${qc("->")} only works on pointers.` },
    { rx: /'main' must return 'int'/, ok: (i) => i.kind === "replace" && i.text.trim() === "int",
        short: () => "main must return int", act: () => `changes the return type to ${qc("int")}`,
        explain: () => `${qc("main")} has to be declared as ${qc("int main()")}, so its return type becomes ${qc("int")}.` },
    { rx: /'> >'/, ok: (i) => (i.kind === "insert" && i.text === " ") || (i.kind === "replace" && i.text.replace(/\s+/g, " ") === "> >"),
        short: () => "use > >", act: () => `writes it as ${qc("> >")}`,
        explain: () => `Before C++11, two closing template brackets have to be written as ${qc("> >")}, with a space.` },
    { rx: /^missing 'typename'/, ok: (i) => i.kind === "insert" && i.text.trim() === "typename",
        short: () => "add typename", act: () => `adds ${qc("typename")}`,
        explain: () => `This type depends on a template parameter, so C++ needs ${qc("typename")} in front of it.` },
    { rx: /^format specifies type/, ok: (i) => i.kind === "replace",
        short: () => "printf format", act: (m, i) => `changes ${qc(i.old)} to ${qc(i.text)}`,
        explain: (m, i) => `The format ${qc(i.old)} doesn't match the type of the value, so it becomes ${qc(i.text)}.` }
];

// Warnings where Clang offers several fixes and the right one depends on what you meant.
const QF_CHOICE = [
    { rx: /using the result of an assignment as a condition/, short: "= or == ?",
        explain: `This condition uses ${qc("=")}, which assigns a value. To compare, use ${qc("==")}. If the assignment is on purpose, keep it and add brackets around it.`,
        opts: [[/^use '=='/, "compare with =="], [/^place parentheses around the assignment/, "keep = (add brackets)"]] },
    { rx: /equality comparison with extraneous parentheses/, short: "== or = ?",
        explain: `This comparison has an extra pair of brackets, which usually means something else was meant. Remove the brackets to keep the comparison, or use ${qc("=")} if you meant to assign.`,
        opts: [[/^remove extraneous parentheses/, "keep == (remove brackets)"], [/^use '='/, "assign with ="]] },
    { rx: /empty parentheses interpreted as a function declaration/, short: "variable or function?",
        explain: `Written like this, ${qc("()")} declares a function, not a variable. Remove the brackets or use an initializer to make it a variable.`,
        opts: [[/^remove parentheses/, "remove the ()"], [/^replace parentheses with an initializer/, "use an initializer"]] },
    { rx: /'&&' within '\|\|'/, short: "&& inside ||",
        explain: `${qc("&&")} is worked out before ${qc("||")}. Brackets make that order visible.`,
        opts: [[/^place parentheses around the '&&'/, "add brackets around &&"]] },
    { rx: /operator '(.+?)' has lower precedence than '(.+?)'/, short: "operator order",
        explain: `Two operators here could be read in either order. Pick which part should be worked out first.`,
        opts: [[/^place parentheses around the '(.+?)' expression/, (m) => `do ${m[1]} first`]] }
];

function optionLabel(rule, note) {
    if (rule) for (const [rx, lab] of rule.opts) { const m = rx.exec(note); if (m) return typeof lab === "function" ? lab(m) : lab; }
    return note.replace(/ to silence this warning$/, "");
}

const tagLine = (d) => `Line ${d.line}`;

// the text for one of Clang's own fix-its
function wordClangFix(d, own, code, lines, starts, guess) {
    const info = editInfo(own.edits, code, lines, starts);
    if (guess && info.kind === "replace") {
        return { short: `did you mean ${info.text}?`, act: `changes ${qc(info.old)} to ${qc(info.text)}`,
            explain: `Changes ${qc(info.old)} to ${qc(info.text)}. Clang guessed this from a similar name, so only use it if that's what you meant.` };
    }
    if (!guess) for (const r of QF_CLANG) {
        const m = r.rx.exec(d.message);
        if (m && r.ok(info, m)) return { short: r.short(m, info), act: r.act(m, info), explain: r.explain(m, info) };
    }
    const w = editWords(info);
    return { short: w.short, act: w.act,
        explain: `Clang says: “${escapeHtml(d.message)}”. This fix ${w.act}.` + (guess ? " It's a guess, so check it's what you meant." : "") };
}

function computeQuickFixes() {
    const code = el.codeTextarea.value;
    const lines = code.split("\n");
    const starts = [];
    { let p = 0; for (const l of lines) { starts.push(p); p += l.length + 1; } }
    const fixes = [];
    const includes = includedHeaders(code);
    const hasAll = includes.has("bits/stdc++.h");
    const usingStd = /\busing\s+namespace\s+std\s*;/.test(code);
    const year = cppStdYear();
    const S = stdSymbols;
    const ok = (h) => S && S.available.includes(h) && (S.since[h] || 0) <= year;
    // 1) missing standard headers, grouped by header
    const byHeader = new Map(), includeDiags = new Set(), includeLines = new Set();
    const choose = [];
    if (S && !hasAll) {
        const wanted = [];
        diagnostics.forEach((d) => {
            const mn = missingNameOf(d, lines);
            if (!mn) return;
            let hs = null;
            if (mn.ns === "std") hs = S.std[mn.name];
            else hs = (usingStd && S.std[mn.name]) || S.c[mn.name];
            if (!hs) return;
            const cands = hs.filter(ok);
            if (!cands.length || cands.some((h) => includes.has(h))) return; // not available, or already there (an include won't help)
            wanted.push({ d, name: mn.name, cands, ambiguous: S.ambiguous.includes(mn.name) });
        });
        // names with one header first, then the others prefer a header already being added
        wanted.sort((a, b) => a.cands.length - b.cands.length);
        for (const w of wanted) {
            includeDiags.add(w.d); includeLines.add(w.d.line);
            if (w.ambiguous) { choose.push(w); continue; }
            const h = w.cands.find((c) => byHeader.has(c)) || w.cands[0];
            if (!byHeader.has(h)) byHeader.set(h, { names: [], diags: [] });
            const g = byHeader.get(h);
            if (!g.names.includes(w.name)) g.names.push(w.name);
            g.diags.push(w.d);
        }
    }
    const insertAt = includeInsertPoint(code);
    const incEdit = (h) => [{ from: insertAt, to: insertAt, text: `#include <${h}>\n` }];
    for (const [h, g] of byHeader) {
        fixes.push({ kind: "include", key: "inc:" + h, diags: g.diags, certain: true, edits: incEdit(h),
            tag: `<${h}>`, short: g.names.join(", "), act: `adds ${qc(`#include <${h}>`)}`,
            explain: `Adds ${qc(`#include <${h}>`)} at the top of the file. ${listNames(g.names)} ${g.names.length === 1 ? "is" : "are"} declared in this header.` });
    }
    const seenChoice = new Map();
    for (const w of choose) {
        if (seenChoice.has(w.name)) { seenChoice.get(w.name).diags.push(w.d); continue; }
        const f = { kind: "choose", key: "incc:" + w.name, diags: [w.d], certain: false, tag: w.name, short: "in more than one header",
            explain: w.name === "abs"
                ? `${qc("abs")} for whole numbers is in ${qc("<cstdlib>")}, and for decimal numbers in ${qc("<cmath>")}. Pick the one you need.`
                : `${qc(w.name)} is declared in more than one header. Pick the one you need.`,
            options: w.cands.map((h) => ({ label: `#include <${h}>`, act: `adds ${qc(`#include <${h}>`)}`, edits: incEdit(h) })) };
        seenChoice.set(w.name, f);
        fixes.push(f);
    }
    // 2) Clang's own fix-its (not for errors an include will fix: those "did you mean 'count'?" guesses are wrong)
    const firstErrOnLine = new Map();
    diagnostics.filter((d) => d.severity === "error").forEach((d) => {
        const k = d.line, cur = firstErrOnLine.get(k);
        if (!cur || d.col < cur.col) firstErrOnLine.set(k, d);
    });
    diagnostics.forEach((d) => {
        // errors on a line with a missing header are mostly knock-on errors that vanish once it's added
        if (!d.fixits || !d.fixits.length || includeDiags.has(d) || includeLines.has(d.line)) return;
        const toEdits = (fx) => fx.edits.map((e) => ({ from: lineColToIndex(lines, starts, e.l1, e.c1), to: lineColToIndex(lines, starts, e.l2, e.c2), text: e.text }))
            .filter((e) => e.from >= 0 && e.to >= e.from);
        const own = d.fixits.find((f) => f.note === null);
        const alts = d.fixits.filter((f) => f.note !== null);
        const guess = /did you mean '(?!to use)/.test(d.message);
        const certain = !!own && !alts.length && !guess && d.severity === "error"
            && firstErrOnLine.get(d.line) === d && !includeLines.has(d.line);
        const key = `L${d.line}:${d.col}:${d.message}`;
        if (own) {
            const edits = toEdits(own);
            if (edits.length) fixes.push(Object.assign({ kind: "clang", key, diags: [d], certain, guess, edits, tag: tagLine(d) },
                wordClangFix(d, own, code, lines, starts, guess)));
        }
        if (alts.length) {
            const rule = QF_CHOICE.find((r) => r.rx.test(d.message));
            const rank = (note) => (rule ? rule.opts.findIndex(([rx]) => rx.test(note)) : -1) >>> 0; // curated order, unknown last
            const options = alts.slice().sort((x, y) => rank(x.note) - rank(y.note))
                .map((f) => { const label = optionLabel(rule, f.note); return { label, act: escapeHtml(label), edits: toEdits(f) }; })
                .filter((o) => o.edits.length);
            if (options.length) fixes.push({ kind: "choose", key: key + ":opts", diags: [d], certain: false, tag: tagLine(d),
                short: rule ? rule.short : "pick a fix",
                explain: rule ? rule.explain : `Clang says: “${escapeHtml(d.message)}”. It offers ${options.length === 1 ? "one fix" : options.length + " fixes"}; pick the one you meant.`,
                options });
        }
    });
    fixes.forEach((f, i) => { f.id = i; });
    return fixes;
}

// Apply edits to the code on screen as one Undo step, then check again
function applyQuickEdits(editLists) {
    if (checkKeyNow() !== quickFixesFor) { showToast("The code changed: checking it again first", "info"); scheduleCheck(50); return false; }
    const ta = el.codeTextarea, old = ta.value;
    const edits = editLists.flat().map((e, i) => Object.assign({ i }, e));
    // includes at the same spot keep their order; everything applied from the bottom up
    edits.sort((a, b) => b.from - a.from || b.i - a.i);
    for (let k = 1; k < edits.length; k++) if (edits[k].to > edits[k - 1].from && edits[k].from !== edits[k - 1].from) return false; // overlapping: skip
    let text = old, caret = ta.selectionStart;
    for (const e of edits) {
        text = text.slice(0, e.from) + e.text + text.slice(e.to);
        if (e.from < caret) caret = Math.max(e.from + e.text.length, caret + e.text.length - (e.to - e.from));
    }
    edit(0, old.length, text, caret, caret, true);
    qfInstant = true;
    scheduleCheck(50);
    return true;
}

function applyFix(id, optionIndex) {
    const f = quickFixes.find((x) => x.id === id);
    if (!f) return;
    const edits = f.kind === "choose" ? (f.options[optionIndex] || {}).edits : f.edits;
    if (edits && applyQuickEdits([edits])) showToast("Fix applied", "success");
}

function applyAllCertain() {
    const sure = quickFixes.filter((f) => f.certain);
    if (!sure.length) return;
    if (applyQuickEdits(sure.map((f) => f.edits))) showToast(`Applied ${sure.length} fix${sure.length === 1 ? "" : "es"}`, "success");
}

// one "Fix | what it does" button (error popup, and the options under Choose)
function splitFixButton(f, act, opt) {
    return `<button type="button" class="dt-fix${f.guess ? " guess" : ""}" data-fix="${f.id}"${opt === undefined ? "" : ` data-opt="${opt}"`}>`
        + `<span class="dt-fix-go">Fix</span><span class="dt-fix-what">${act}</span></button>`;
}

// ---- the bar above the code ----
const qfInfoOpen = new Set(), qfChooseOpen = new Set();   // by fix key, so they survive re-checks
// The bar moves the code down when it appears (and up when it goes). With one error it waits
// QF_WAIT_MS after the check finishes, so it doesn't flash while you're mid-line; with 2+ errors it
// shows straight away. Typing cancels the wait (the next check starts it again). After a Fix click
// it updates at once.
const QF_WAIT_MS = 2000;
let qfCheckedAt = 0, qfWaitTimer = 0, qfInstant = false;
function renderQuickFixBar() {
    const bar = document.getElementById("qfBar");
    if (!bar) return;
    const n = quickFixes.length, sure = quickFixes.filter((f) => f.certain).length;
    const shown = !bar.classList.contains("hidden");
    clearTimeout(qfWaitTimer);
    if (shown !== n > 0 && !qfInstant) {
        const errors = diagnostics.filter((d) => d.severity === "error").length;
        const wait = n > 0 && errors >= 2 ? 0 : QF_WAIT_MS - (performance.now() - qfCheckedAt);
        if (wait > 0) { qfWaitTimer = setTimeout(renderQuickFixBar, wait + 20); return; }
    }
    if (shown !== n > 0) qfInstant = false;
    if (!n) { bar.classList.add("hidden"); bar.innerHTML = ""; qfOpen = false; return; }
    const chev = qfOpen ? ICONS.chevUp : ICONS.chevDown;
    let html = `<div class="qf-row">${ICONS.warn}<span class="qf-title">${n} quick fix${n === 1 ? "" : "es"}</span><span class="qf-fill"></span>`
        + (sure ? `<button type="button" class="qf-all" title="Applies only the fixes that are certain">Fix all ${sure}</button>` : "")
        + `<button type="button" class="qf-toggle" aria-expanded="${qfOpen}">${qfOpen ? "Hide" : "Show"}${chev}</button></div>`;
    if (qfOpen) {
        html += `<div class="qf-list">` + quickFixes.map((f) => {
            const k = escapeHtml(f.key), info = qfInfoOpen.has(f.key), pick = qfChooseOpen.has(f.key);
            const go = f.kind === "choose"
                ? `<button type="button" class="qf-go" data-choose="${k}" aria-expanded="${pick}">Choose</button>`
                : `<button type="button" class="qf-go${f.guess ? " guess" : ""}" data-fix="${f.id}">Fix</button>`;
            let row = `<div class="qf-item"><span class="qf-tag">${escapeHtml(f.tag)}</span><span class="qf-short">${escapeHtml(f.short)}</span>`
                + go + `<button type="button" class="qf-info${info ? " on" : ""}" data-info="${k}" aria-expanded="${info}" title="What this fix does">${ICONS.info}</button></div>`;
            if (f.kind === "choose" && pick) row += `<div class="qf-opts">` + f.options.map((o, j) => splitFixButton(f, o.act, j)).join("") + `</div>`;
            if (info) row += `<div class="qf-expl">${f.explain}</div>`;
            return row;
        }).join("") + `</div>`;
    }
    bar.innerHTML = html;
    bar.classList.remove("hidden");
}

// buttons for one diagnostic, used by the error popup
function fixButtonsFor(d) {
    const own = quickFixes.filter((f) => f.diags.includes(d));
    if (!own.length) return "";
    return `<div class="dt-fixes">` + own.map((f) => f.kind === "choose"
        ? f.options.map((o, j) => splitFixButton(f, o.act, j)).join("")
        : splitFixButton(f, f.act)).join("") + `</div>`;
}

// Switching to other code (a problem, a Studio file, the other mode) drops the old fixes at once:
// they belong to code that is no longer on screen.
let qfDoc = "";
function quickFixDocCheck() {
    const doc = inProblems() ? "p:" + editorUid : "s:" + activeFile;
    if (doc === qfDoc) return;
    qfDoc = doc;
    quickFixes = []; quickFixesFor = ""; qfOpen = false;
    clearTimeout(qfWaitTimer);
    const bar = document.getElementById("qfBar");
    if (bar) { bar.classList.add("hidden"); bar.innerHTML = ""; }
}

// called whenever the diagnostics on screen change
function refreshQuickFixes() {
    quickFixDocCheck();
    const needData = !stdSymbols && diagnostics.some((d) => QF_NAME_RX.some(([rx]) => rx.test(d.message)));
    if (needData) { loadStdSymbols().then(() => refreshQuickFixes()); }
    if (!diagnostics.length) { quickFixes = []; qfCheckedAt = performance.now(); }
    else if (checkedKey === checkKeyNow()) { quickFixes = computeQuickFixes(); quickFixesFor = checkKeyNow(); qfCheckedAt = performance.now(); }
    else return; // typing since the last check: keep what's shown; a click re-checks first
    renderQuickFixBar();
    qfInstant = false; // only the check right after a Fix click skips the wait
}

function initQuickFixes() {
    const bar = document.getElementById("qfBar");
    const flip = (set, key) => { if (set.has(key)) set.delete(key); else set.add(key); renderQuickFixBar(); };
    const onClick = (e) => {
        const b = e.target.closest("[data-fix]");
        if (b) { e.preventDefault(); applyFix(+b.dataset.fix, b.dataset.opt === undefined ? undefined : +b.dataset.opt); hideDiagTooltip(); return; }
        const i = e.target.closest("[data-info]");
        if (i) { flip(qfInfoOpen, i.dataset.info); return; }
        const c = e.target.closest("[data-choose]");
        if (c) { flip(qfChooseOpen, c.dataset.choose); return; }
        if (e.target.closest(".qf-all")) { applyAllCertain(); return; }
        if (e.target.closest(".qf-toggle")) { qfOpen = !qfOpen; renderQuickFixBar(); }
    };
    if (bar) bar.addEventListener("click", onClick);
    el.codeTextarea.addEventListener("input", () => clearTimeout(qfWaitTimer));
    el.diagTooltip.addEventListener("pointerdown", (e) => { if (e.target.closest("[data-fix]")) e.preventDefault(); }); // keep the editor focused
    el.diagTooltip.addEventListener("click", onClick);
}
