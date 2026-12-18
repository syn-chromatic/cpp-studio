"use strict";

// Replace only the lines that changed (typing touches one line, so the DOM work stays tiny
// even in long files). `items` are full HTML strings, one element per line.
const renderedLines = new WeakMap();
function patchLines(box, items) {
    const prev = renderedLines.get(box) || [];
    const m = prev.length, n = items.length;
    let a = 0;
    while (a < m && a < n && prev[a] === items[a]) a++;
    let s = 0;
    while (s < m - a && s < n - a && prev[m - 1 - s] === items[n - 1 - s]) s++;
    if (box.childNodes.length !== m) { box.innerHTML = items.join(""); renderedLines.set(box, items); return; }
    const oldEnd = m - s, newEnd = n - s, kids = box.children;
    const same = Math.min(oldEnd, newEnd) - a;
    for (let i = 0; i < same; i++) kids[a + i].outerHTML = items[a + i];
    for (let i = oldEnd - 1; i >= a + same; i--) kids[i].remove();
    if (newEnd > a + same) {
        const t = document.createElement("template");
        t.innerHTML = items.slice(a + same, newEnd).join("");
        box.insertBefore(t.content, kids[a + same] || null);
    }
    renderedLines.set(box, items);
}

function renderEditor() {
    const code = el.codeTextarea.value;
    const lines = code.split("\n");

    const diagMap = new Map();
    diagnostics.forEach(d => {
        if (!diagMap.has(d.line) || d.severity === "error") {
            diagMap.set(d.line, d.severity);
        }
    });

    // Gutter
    patchLines(el.gutter, lines.map((_, i) => {
        const sev = diagMap.get(i + 1);
        const cls = sev === "error" ? "gutter-line err" : (sev === "warning" ? "gutter-line warn" : "gutter-line");
        return `<div class="${cls}">${i + 1}</div>`;
    }));

    // Highlighted lines (single-pass tokenizer; never re-scans generated markup)
    const hlLines = HL(code);
    patchLines(el.highlightLayer, lines.map((_, i) => `<div class="line-span">${hlLines[i] || " "}</div>`));

    // Exact-range squiggles (transparent text layer under the code, same font metrics).
    // Lines without a problem stay blank, so typing on them never touches this layer.
    const rangesByLine = new Map();
    const seenRange = new Set();
    diagnostics.forEach(d => {
        const key = `${d.line}:${d.col}:${d.len || 1}:${d.severity}`;
        if (seenRange.has(key)) return;
        seenRange.add(key);
        if (!rangesByLine.has(d.line)) rangesByLine.set(d.line, []);
        rangesByLine.get(d.line).push(d);
    });
    patchLines(el.diagLayer, lines.map((rawLine, i) => {
        const ranges = rangesByLine.get(i + 1);
        if (!ranges) return `<div class="line-span"> </div>`;
        let line = rawLine;
        // per-character severity: 0 none, 1 warning, 2 error (errors win where ranges overlap)
        const sev = [];
        for (const r of ranges) {
            const start = Math.max(0, r.col - 1);
            const end = start + Math.max(1, r.len || 1);
            if (line.length < end) line = line.padEnd(end, " ");
            const v = r.severity === "error" ? 2 : 1;
            for (let k = start; k < end; k++) sev[k] = Math.max(sev[k] || 0, v);
        }
        let out = "";
        let k = 0;
        while (k < line.length) {
            const v = sev[k] || 0;
            let j = k + 1;
            while (j < line.length && (sev[j] || 0) === v) j++;
            const text = escapeHtml(line.slice(k, j));
            out += v ? `<span class="${v === 2 ? "sq-err" : "sq-warn"}">${text}</span>` : text;
            k = j;
        }
        return `<div class="line-span">${out || " "}</div>`;
    }));

    // Sync textarea dimensions to pre dimensions so scrolling never clips
    el.codeTextarea.style.height = Math.max(el.highlightLayer.scrollHeight, 360) + "px";
    el.codeTextarea.style.width = Math.max(el.highlightLayer.scrollWidth, 360) + "px";
}

function updateCursorStatus() {
    const pos = el.codeTextarea.selectionStart;
    const before = el.codeTextarea.value.slice(0, pos);
    const lines = before.split("\n");
    el.cursorPos.textContent = `Ln ${lines.length}, Col ${lines[lines.length - 1].length + 1}`;
}

function openAutocomplete(force = false) {
    if (!force && !settings.suggestions) { el.intellisensePopup.classList.add("hidden"); return; }
    const pos = el.codeTextarea.selectionStart;
    const before = el.codeTextarea.value.slice(0, pos);
    const lineText = before.split("\n").pop() || "";

    let matches = [];
    let replaceLen = 0;

    if (/^\s*#include\s*<([^>]*)$/.test(lineText)) {
        const q = lineText.match(/<([^>]*)$/)[1].toLowerCase();
        replaceLen = q.length;
        matches = HEADERS_LIST
            .filter(h => h.startsWith(q))
            .map(h => ({ label: `<${h}>`, insert: `${h}>`, back: 0, detail: "C++17 Header" }));
    } else {
        // real completion from the compiler: members after "." "->" "::", and every visible name otherwise
        const word = (/([A-Za-z_]\w*)$/.exec(lineText) || ["", ""])[1];
        const head = lineText.slice(0, lineText.length - word.length);
        const member = /(\.|->|::)\s*$/.test(head) && !/\d\.\s*$/.test(head);
        if (/\/\/|^\s*#/.test(head) || insideString(head)) { el.intellisensePopup.classList.add("hidden"); return; }
        if (member) {
            semanticSuggest(pos, word, true, []);
            return;
        }
        const tok = lineText.match(/([a-zA-Z_:]+)$/);
        const q = tok ? tok[1].toLowerCase() : "";
        if (!force && q.length < 2) {
            el.intellisensePopup.classList.add("hidden");
            return;
        }
        replaceLen = q.length;
        matches = INTELLISENSE_ITEMS.filter(item => !q || item.label.toLowerCase().includes(q)).map((m) => ({ ...m, replaceLen }));
        if (word.length >= 1 && !/::/.test(q)) { semanticSuggest(pos, word, false, matches); return; }
    }

    if (matches.length === 0) {
        el.intellisensePopup.classList.add("hidden");
        return;
    }

    suggestItems = groupSuggestions(matches.map(m => ({ ...m, replaceLen })));
    suggestIdx = 0;

    showSuggest(pos);
}

function insideString(head) {
    let inS = false, q = "";
    for (let i = 0; i < head.length; i++) {
        const c = head[i];
        if (inS) { if (c === "\\") i++; else if (c === q) inS = false; }
        else if (c === '"' || c === "'") { inS = true; q = c; }
    }
    return inS;
}

// ---- semantic completion: clang's own -code-completion-at, so it knows every type and function,
// including your other Studio files (#include "helper.cpp") ----
let semCache = { key: "", items: null }, semTimer = 0, semPendingKey = "";
function parseCompletions(out) {
    const seen = new Map();
    out.split("\n").forEach((line) => {
        const m = /^COMPLETION: (\S+)(?: : (.*))?$/.exec(line);
        if (!m) return;
        const name = m[1], pat = m[2] || "";
        if (name === "Pattern" || /^(_|operator\b|~)/.test(name) || name.startsWith("operator")) return;
        const ret = (/^\[#(.*?)#\]/.exec(pat) || [, ""])[1];
        const isFn = /\(/.test(pat.replace(/^\[#.*?#\]/, "")) && !/::$/.test(pat);
        const isScope = /::$/.test(pat);
        const args = isFn ? (/\((.*)\)/.exec(pat.replace(/\[#[^#]*#\]/g, "")) || [, ""])[1].replace(/<#|#>|\{#|#\}/g, "").replace(/\b__(\w)/g, "$1") : "";
        let detail = isScope ? "namespace / class" : isFn ? `${ret ? ret.replace(/std::__\w+::/g, "std::") + " " : ""}${name}(${args})` : (ret ? ret.replace(/std::__\w+::/g, "std::") : "");
        const prev = seen.get(name);
        if (prev) { prev.over = (prev.over || 0) + 1; return; }
        const kind = isFn ? "fn" : isScope || (!ret && !/^\[#/.test(pat)) ? "type" : "var";
        seen.set(name, { label: name, detail, insert: isFn ? name + "()" : isScope ? name + "::" : name, back: isFn && args.trim() ? 1 : 0, kind, sem: true });
    });
    return [...seen.values()].map((it) => (it.over ? Object.assign(it, { detail: it.detail + `  (+${it.over} overload${it.over > 1 ? "s" : ""})` }) : it));
}
function semanticSuggest(pos, word, member, snippetItems) {
    const code = el.codeTextarea.value, start = pos - word.length;
    const key = activeFile + "\u0000" + start + "\u0000" + code.slice(0, start) + "\u0000" + code.slice(pos);
    const show = (items, loading) => {
        if (el.codeTextarea.selectionStart !== pos) return;
        const w = word.toLowerCase();
        const dotted = member && /(\.|->)\s*[A-Za-z_]*$/.test(el.codeTextarea.value.slice(0, pos));
        const pool = dotted ? (items || []).filter((it) => !/::$/.test(it.insert)) : (items || []);
        let sem = pool.filter((it) => it.label.toLowerCase().startsWith(w));
        if (w) sem = sem.concat(pool.filter((it) => !it.label.toLowerCase().startsWith(w) && it.label.toLowerCase().includes(w)));
        if (!member && w.length < 2) sem = [];
        const merged = snippetItems.concat(sem.slice(0, 80).map((it) => ({ ...it, replaceLen: word.length })));
        if (loading) merged.push({ label: "Loading suggestions…", detail: "", insert: "", replaceLen: 0, inert: true });
        if (!merged.length) { el.intellisensePopup.classList.add("hidden"); return; }
        suggestItems = groupSuggestions(merged); suggestIdx = 0; showSuggest(pos);
    };
    if (semCache.key === key && semCache.items) { show(semCache.items, false); return; }
    if (toolchain.state !== "ready") { show(null, false); return; }
    if (!member && word.length < 2) { show(null, false); return; }
    show(null, true);
    if (semPendingKey === key) return; // same spot already being completed
    clearTimeout(semTimer);
    semTimer = setTimeout(async () => {
        semPendingKey = key;
        const rows = code.slice(0, start).split("\n");
        const line = rows.length, col = new TextEncoder().encode(rows[rows.length - 1]).length + 1;
        const res = await compileRequest("complete", activeFile, code, { line, col });
        if (semPendingKey === key) semPendingKey = "";
        if (!res || !res.ok) return;
        semCache = { key, items: parseCompletions(res.stdout || "") };
        // refresh against whatever has been typed since (now served from the cache)
        if (document.activeElement === el.codeTextarea) openAutocomplete(false);
    }, member ? 60 : 160);
}

// Put the suggestion list right under the word being typed (or above it when there's no room below)
let sgCharW = 0, sgCharFont = null;
function placeSuggest(pos) {
    const pop = el.intellisensePopup;
    const before = el.codeTextarea.value.slice(0, pos);
    const rows = before.split("\n");
    const ln = rows.length, col = rows[rows.length - 1].length;
    const cs = getComputedStyle(el.codeTextarea);
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if (sgCharFont !== font) {
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = font; sgCharW = ctx.measureText("MMMMMMMMMM").width / 10; sgCharFont = font;
    }
    const lh = parseFloat(cs.lineHeight) || 22;
    const ta = el.codeTextarea.getBoundingClientRect(), par = (pop.offsetParent || pop.parentElement).getBoundingClientRect();
    const sc = el.codeScroller.getBoundingClientRect();
    const caretTop = ta.top - par.top + (parseFloat(cs.paddingTop) || 0) + (ln - 1) * lh;
    const caretLeft = ta.left - par.left + (parseFloat(cs.paddingLeft) || 0) + col * sgCharW;
    const visTop = sc.top - par.top, visBottom = sc.bottom - par.top;
    const ph = pop.offsetHeight, pw = pop.offsetWidth;
    const below = caretTop + lh + 2;
    const top = below + ph <= visBottom || caretTop - ph - 2 < visTop ? below : caretTop - ph - 2;
    pop.style.top = Math.round(top) + "px";
    pop.style.left = Math.round(Math.max(4, Math.min(caretLeft - 6, par.width - pw - 4))) + "px";
}
function showSuggest(pos) {
    renderAutocompleteList();
    el.intellisensePopup.classList.remove("hidden");
    placeSuggest(pos);
}


const IS_GROUPS = [["snip", "Snippets", "&lt;&gt;"], ["fn", "Functions", "&#402;"], ["var", "Variables", "x"], ["type", "Types and namespaces", "T"], ["hdr", "Headers", "#"]];
const kindOf = (it) => it.inert ? "" : it.kind || (/^<.*>$/.test(it.label) ? "hdr" : "snip");
// group the list (Snippets, Functions, Variables, Types) keeping each group's order
function groupSuggestions(list) {
    const order = IS_GROUPS.map((g) => g[0]);
    const rank = (it) => { const r = order.indexOf(kindOf(it)); return r < 0 ? 99 : r; };
    return list.map((it, i) => [it, i]).sort((a, b) => (rank(a[0]) - rank(b[0])) || a[1] - b[1]).map((x) => x[0]);
}
function renderAutocompleteList() {
    let html = "", lastKind = null;
    const groups = new Set(suggestItems.map(kindOf));
    suggestItems.forEach((item, i) => {
        const k = kindOf(item);
        const g = IS_GROUPS.find((x) => x[0] === k);
        if (k !== lastKind && g && groups.size > 1) html += `<div class="is-sec">${g[1]}</div>`;
        lastKind = k;
        if (item.inert) { html += `<div class="is-loading"><span class="is-spin"></span>${escapeHtml(item.label)}</div>`; return; }
        html += `<button type="button" class="intellisense-item k-${k || "none"} ${i === suggestIdx ? "selected" : ""}" data-idx="${i}">
            <span class="is-left">${g ? `<span class="is-ic">${g[2]}</span>` : ""}<span class="intellisense-label">${escapeHtml(item.label)}</span></span>
            <span class="intellisense-detail">${escapeHtml(item.detail)}</span>
        </button>`;
    });
    el.intellisensePopup.innerHTML = html;

    // keep the highlighted item visible (scroll only the popup, never the page)
    const pop = el.intellisensePopup, sel = pop.querySelector(".intellisense-item.selected");
    if (sel) {
        const top = sel.offsetTop, bottom = top + sel.offsetHeight;
        if (top < pop.scrollTop) pop.scrollTop = top;
        else if (bottom > pop.scrollTop + pop.clientHeight) pop.scrollTop = bottom - pop.clientHeight;
    }

    el.intellisensePopup.querySelectorAll(".intellisense-item").forEach(btn => {
        btn.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            applyAutocomplete(parseInt(btn.dataset.idx, 10));
        });
    });
}

function applyAutocomplete(idx) {
    const item = suggestItems[idx];
    if (!item || item.inert) return;
    const pos = el.codeTextarea.selectionStart;
    const start = pos - item.replaceLen;
    const val = el.codeTextarea.value;
    el.codeTextarea.value = val.slice(0, start) + item.insert + val.slice(pos);
    const nextCursor = start + item.insert.length - (item.back || 0);
    el.codeTextarea.setSelectionRange(nextCursor, nextCursor);
    el.intellisensePopup.classList.add("hidden");
    handleCodeInput();
}

// ---- Studio files in this browser's storage, safe with several tabs open ----
// Each tab remembers the version it last saved or loaded (studioSynced). A save writes only the
// files this tab changed since then; files it didn't touch take the stored (maybe newer) version.
let saveTimer = 0;
let studioSynced = Object.assign({}, window.__studioLoaded || {});
const inProblems = () => document.body.classList.contains("mode-problems");
let storageWarned = false;
function storageFailed() {
    if (storageWarned) return;
    storageWarned = true;
    showNotice("storage-full", "error", "<strong>Your work couldn't be saved in this browser.</strong> Its storage may be full or blocked (private window?). Open Backup and download a backup so nothing is lost.",
        [{ label: "Open Backup", fn: () => { clearNotice("storage-full"); document.getElementById("backupBtn").click(); } },
         { label: "Dismiss", fn: () => clearNotice("storage-full") }]);
}
function studioNow() { // this tab's Studio files, including the editor's unsaved text
    if (!inProblems()) projectBuffers[activeFile] = el.codeTextarea.value;
    else if (typeof studioState !== "undefined" && studioState) projectBuffers[studioState.file] = studioState.code;
    return projectBuffers;
}
function readStoredStudio() {
    try { const st = JSON.parse(localStorage.getItem(STUDIO_KEY) || "null"); return st && st.files && typeof st.files === "object" ? st : null; } catch (_) { return null; }
}
// Merge this tab's files with the stored ones; returns {files, changedHere}
function mergeStudio(stored) {
    const mine = studioNow(), base = studioSynced, theirs = stored ? stored.files : null, out = {};
    const curFile = inProblems() && studioState ? studioState.file : activeFile;
    let changedHere = false;
    Object.keys(mine).forEach((n) => {
        if (mine[n] !== base[n]) { out[n] = mine[n]; changedHere = true; }         // edited or created here
        else if (theirs && typeof theirs[n] === "string") out[n] = theirs[n];      // untouched here: take the stored version
        else if (!theirs || n === curFile) out[n] = mine[n];                       // nothing stored yet / keep the open file
        // else: deleted in another tab
    });
    Object.keys(base).forEach((n) => { if (!(n in mine)) changedHere = true; });   // deleted or renamed here
    if (theirs) Object.keys(theirs).forEach((n) => {
        if (!(n in out) && !(n in mine) && !(n in base) && typeof theirs[n] === "string") out[n] = theirs[n]; // created in another tab
    });
    return { files: out, changedHere };
}
// Put merged files into this tab (editor text too, when it wasn't edited here)
function applyStudio(files) {
    const cur = inProblems() && studioState ? studioState.file : activeFile;
    const names = Object.keys(files);
    const before = Object.keys(projectBuffers).join("\n");
    setBuffers(Object.entries(files));
    studioSynced = Object.assign({}, files);
    if (inProblems()) {
        if (studioState) {
            if (!(studioState.file in files)) studioState.file = names[0];
            studioState.code = files[studioState.file];
            activeFile = studioState.file;
        }
    } else if (!(cur in files)) {
        switchFile(names[0], true);
    } else if (files[cur] !== el.codeTextarea.value) {
        const a = el.codeTextarea.selectionStart, b = el.codeTextarea.selectionEnd;
        el.codeTextarea.value = files[cur];
        el.codeTextarea.setSelectionRange(Math.min(a, files[cur].length), Math.min(b, files[cur].length));
        if (codeHist) codeHist.check();
        diagnostics = [];
        renderEditor(); updateCursorStatus(); scheduleCheck(300);
    }
    if (names.join("\n") !== before) renderExplorer();
}
function saveStudio() {
    if (!el.codeTextarea) return;
    const stored = readStoredStudio();
    const { files, changedHere } = mergeStudio(stored);
    if (changedHere || !stored) {
        const cur = inProblems() && studioState ? studioState.file : activeFile;
        try { localStorage.setItem(STUDIO_KEY, JSON.stringify({ files, active: cur })); }
        catch (_) { storageFailed(); return; }
    }
    applyStudio(files);
}
function saveStudioIfChanged() {
    clearTimeout(saveTimer);
    const mine = studioNow();
    const changed = Object.keys(mine).some((n) => mine[n] !== studioSynced[n]) || Object.keys(studioSynced).some((n) => !(n in mine));
    if (changed) saveStudio();
}
window.addEventListener("beforeunload", saveStudioIfChanged);
// phones often skip beforeunload when an app is switched away or killed
window.addEventListener("pagehide", saveStudioIfChanged);
document.addEventListener("visibilitychange", () => { if (document.hidden) saveStudioIfChanged(); });
// another tab saved: take its changes for every file this tab hasn't edited
window.addEventListener("storage", (e) => {
    if (e.key !== STUDIO_KEY || !e.newValue) return;
    let st = null;
    try { st = JSON.parse(e.newValue); } catch (_) { return; }
    if (!st || !st.files) return;
    applyStudio(mergeStudio(st).files);
});

function handleCodeInput() {
    if (codeHist) codeHist.check();
    clearTimeout(saveTimer); saveTimer = setTimeout(saveStudioIfChanged, 300);
    if (!inProblems()) projectBuffers[activeFile] = el.codeTextarea.value;
    if (el.modifiedDot.classList.contains("hidden")) el.modifiedDot.classList.remove("hidden");
    if (diagnostics.length && diagnosticsLineCount !== el.codeTextarea.value.split("\n").length) {
        diagnostics = [];
        syncDiagnosticsUI();
    } else {
        renderEditor();
    }
    updateCursorStatus();
    scheduleCheck(700);
    el.codeTextarea.dispatchEvent(new Event("codechange"));
}
