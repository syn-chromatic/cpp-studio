"use strict";
// Draws the editor (gutter, colours, squiggles; only changed lines) and reacts to edits.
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
    if (typeof quickFixDocCheck === "function") quickFixDocCheck();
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
