"use strict";
// Squiggle tooltips, the Problems list and error counts.
// ---- hover / tap tooltip for underlined code ----
let tipTimer = null;
let tipKey = "";
let charWCache = { font: "", w: 8.4 };

// Width of one character of code, measured on the page itself (the code font with its real size).
// Not from getComputedStyle().font: with ligatures turned off that string is empty in Chrome, so a
// canvas would measure a default font instead and every column would drift.
function getCharWidth() {
    const cs = getComputedStyle(el.highlightLayer);
    const font = cs.fontFamily + "|" + cs.fontSize;
    if (charWCache.font !== font || !charWCache.w) {
        const probe = document.createElement("span");
        probe.textContent = "0".repeat(100);
        probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;left:0;top:0";
        el.highlightLayer.appendChild(probe);
        const w = probe.getBoundingClientRect().width / 100;
        probe.remove();
        if (w > 0) charWCache = { font, w };
    }
    return charWCache.w;
}
if (document.fonts) document.fonts.addEventListener("loadingdone", () => { charWCache.font = ""; });

// Mouse point -> {line (1-based), ch (0-based character on that line), text}. Tabs count as the
// width they're drawn with, so tab-indented lines line up with what's under the mouse.
let cpLines = { v: null, lines: [] };
function codePointAt(clientX, clientY) {
    const rect = el.codeTextarea.getBoundingClientRect(); // already includes scroll offset
    const x = clientX - rect.left - 12;
    const y = clientY - rect.top - 12;
    if (x < 0 || y < 0) return null;
    const v = el.codeTextarea.value;
    if (cpLines.v !== v) cpLines = { v, lines: v.split("\n") };
    const line = Math.floor(y / 22);
    const text = cpLines.lines[line];
    if (text === undefined) return null;
    const vis = x / getCharWidth(), tab = parseInt(getComputedStyle(el.codeTextarea).tabSize, 10) || 4;
    let c = 0, i = 0;
    for (; i < text.length; i++) {
        const w = text[i] === "\t" ? tab - (c % tab) : 1;
        if (vis < c + w) break;
        c += w;
    }
    if (i >= text.length) i = text.length + Math.floor(vis - c); // past the end of the line
    return { line: line + 1, ch: i, text };
}

function diagnosticsAtPoint(clientX, clientY, slack) {
    const p = codePointAt(clientX, clientY);
    if (!p) return [];
    const col = p.ch + 1; // diagnostics are in characters (see parseClangDiagnostics)
    return diagnostics.filter((d) => d.line === p.line && col >= d.col - slack && col < d.col + Math.max(1, d.len || 1) + slack);
}

let tipHideTimer = 0, tipSwitchTimer = 0;
const TIP_GRACE_MS = 500;   // time to move the mouse from the code into the popup
// hide a moment later, so the pointer can move onto the popup (to click a fix); entering it cancels this
function hideDiagTooltipSoon() {
    clearTimeout(tipHideTimer);
    if (el.diagTooltip.classList.contains("hidden")) { hideDiagTooltip(); return; }
    tipHideTimer = setTimeout(() => { if (!el.diagTooltip.matches(":hover")) hideDiagTooltip(); }, TIP_GRACE_MS);
}
function hideDiagTooltip() {
    clearTimeout(tipHideTimer);
    clearTimeout(tipTimer);
    clearTimeout(tipSwitchTimer);
    tipKey = "";
    tipState = null;
    el.diagTooltip.classList.add("hidden");
}

// The popup is a stack of cards: "Function" (what the hovered call takes) on top, then one card per
// error or warning, with Clang's notes folded away (identical notes shown once, as a small pile).
let tipState = null; // {hits, fn: {list, owner} | null, x, y, idx, open: Set of card numbers}
function showDiagTooltip(hits, clientX, clientY, fn) {
    const seen = new Set();
    const unique = hits.filter((d) => {
        const k = d.severity + d.message;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
    tipState = { hits: unique, fn: fn && fn.list && fn.list.length ? fn : null, x: clientX, y: clientY, idx: 0, open: new Set() };
    renderTip();
}
function functionCardHtml(fn, idx) {
    const n = fn.list.length;
    const pager = n > 1 ? `<span class="ht-pager"><button type="button" data-sig="-1" aria-label="Previous way to call it">${ICONS.chevLeft}</button>`
        + `<span class="ht-count">${idx + 1} / ${n}</span><button type="button" data-sig="1" aria-label="Next way to call it">${ICONS.chevRight}</button></span>` : "";
    const label = fn.owner ? fn.owner + "::" + fn.name : fn.name; // vector<int>::insert, std::sort, pow
    const top = `<div class="ht-top">${label ? `<span class="ht-owner">${escapeHtml(label)}</span>` : ""}<span class="ht-fill"></span>${pager}</div>`;
    return `<div class="ht-card"><div class="ht-cap">${ICONS.fn}Function</div><div class="ht-sig">${top}<div class="ht-sigline">${fn.list[idx]}</div></div></div>`;
}
function notesHtml(notes) {
    const groups = new Map();
    notes.forEach((t) => groups.set(t, (groups.get(t) || 0) + 1));
    return `<div class="ht-notes">` + [...groups].map(([t, c]) =>
        `<div class="ht-note${c > 1 ? " pile" + Math.min(c - 1, 2) : ""}"><div class="ht-note-in">${escapeHtml(t)}`
        + (c > 1 ? `<span class="ht-times">(${c} times)</span>` : "") + `</div></div>`).join("") + `</div>`;
}
function diagCardHtml(d, k, open) {
    const err = d.severity === "error", notes = d.notes || [];
    return `<div class="ht-card ht-diag ${err ? "err" : "warn"}"><div class="ht-cap">${err ? ICONS.alertCircle : ICONS.warn}${err ? "Error" : "Warning"}</div>`
        + `<div class="ht-body">${escapeHtml(d.message)}` + (typeof fixButtonsFor === "function" ? fixButtonsFor(d) : "")
        + `<div class="dt-src">${escapeHtml(d.source)} &middot; Ln ${d.line}, Col ${d.col}</div></div>`
        + (notes.length ? `<button type="button" class="ht-notes-row" data-notes="${k}" aria-expanded="${open}">${ICONS.notes}`
            + `<span>${notes.length} note${notes.length === 1 ? "" : "s"} from Clang</span><span class="ht-fill"></span>${open ? "Hide" : "Show"}${open ? ICONS.chevUp : ICONS.chevDown}</button>`
            + (open ? notesHtml(notes) : "") : "")
        + `</div>`;
}
function renderTip() {
    const st = tipState, tip = el.diagTooltip;
    if (!st || (!st.fn && !st.hits.length)) { hideDiagTooltip(); return; }
    tip.className = "diag-tooltip";
    tip.innerHTML = (st.fn ? functionCardHtml(st.fn, st.idx) : "") + st.hits.map((d, k) => diagCardHtml(d, k, st.open.has(k))).join("");
    const s = tip.parentElement.getBoundingClientRect();
    let left = st.x - s.left + 12;
    let top = st.y - s.top + 20;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    if (left + w > s.width - 4) left = Math.max(4, s.width - w - 4);
    if (top + h > s.height - 4) top = Math.max(4, st.y - s.top - h - 10);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
}
// errors show at once; the function card joins when Clang has answered (if the mouse is still there)
function showHover(hits, fnInfo, x, y, key) {
    if (hits.length) showDiagTooltip(hits, x, y, null);
    if (!fnInfo || typeof fetchSignatures !== "function") return;
    fetchSignatures(fnInfo).then((r) => {
        if (tipKey !== key || !r || !r.list.length) return;
        if (tipState && !el.diagTooltip.classList.contains("hidden")) { tipState.fn = r; renderTip(); }
        else showDiagTooltip(hits, x, y, r);
    });
}
function initHoverCards() {
    el.diagTooltip.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); }); // keep the editor focused
    el.diagTooltip.addEventListener("click", (e) => {
        const st = tipState;
        if (!st) return;
        const sig = e.target.closest("[data-sig]");
        if (sig && st.fn) { const n = st.fn.list.length; st.idx = (st.idx + Number(sig.dataset.sig) + n) % n; renderTip(); return; }
        const nb = e.target.closest("[data-notes]");
        if (nb) { const k = Number(nb.dataset.notes); if (st.open.has(k)) st.open.delete(k); else st.open.add(k); renderTip(); }
    });
}

const diagSig = (list) => JSON.stringify(list.map((d) => [d.line, d.col, d.len, d.severity, d.message]));
function setDiagnostics(list, code) {
    checkedKey = checkKeyFor(activeFile, code);
    // Same result as before: leave the screen alone (keeps an open error popup open)
    if (checkState === "done" && diagSig(list) === diagSig(diagnostics) && diagnosticsLineCount === code.split("\n").length) {
        setCheckStatus();
        return;
    }
    diagnostics = list;
    diagnosticsLineCount = code.split("\n").length;
    checkState = "done";
    syncDiagnosticsUI();
}

function syncDiagnosticsUI() {
    hideDiagTooltip();
    const seen = new Set();
    const unique = diagnostics.filter((d) => {
        const key = `${d.line}:${d.col}:${d.severity}:${d.message}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });

    let errCount = 0;
    let warnCount = 0;
    unique.forEach((d) => (d.severity === "error" ? errCount++ : warnCount++));
    el.statusErrCount.textContent = errCount;
    el.statusWarnCount.textContent = warnCount;
    el.problemCountBadge.textContent = unique.length;

    renderEditor();
    setCheckStatus();

    if (unique.length === 0) {
        let msg;
        if (toolchain.state !== "ready") msg = "Error checking is off. Load the compiler to see errors and warnings as you type.";
        else if (checkState === "checking") msg = "Checking...";
        else msg = `No problems detected in <strong>${escapeHtml(activeFile)}</strong>.`;
        el.problemsList.innerHTML = `<div style="padding: 24px; text-align: center; color: var(--text-muted);">${msg}</div>`;
        if (typeof refreshQuickFixes === "function") refreshQuickFixes();
        return;
    }

    el.problemsList.innerHTML = unique.map((d) => {
        const isErr = d.severity === "error";
        const badge = isErr
            ? `<span style="color:var(--accent-red); font-weight:700;">&#10005;</span>`
            : `<span style="color:var(--accent-amber); font-weight:700;">&#9888;</span>`;
        return `
            <button type="button" class="problem-row" data-line="${d.line}" data-col="${d.col}">
                ${badge}
                <div>
                    <div style="color:var(--text-light); font-size:12px;">${escapeHtml(d.message)}</div>
                    <div style="color:var(--text-muted); font-family:var(--font-mono); font-size:11px; margin-top:2px;">
                        ${escapeHtml(activeFile)} [Ln ${d.line}, Col ${d.col}] &middot; <span style="color:var(--msg-sky-1);">${escapeHtml(d.source)}</span>
                    </div>
                </div>
            </button>
        `;
    }).join("");

    el.problemsList.querySelectorAll(".problem-row").forEach((row) => {
        row.addEventListener("click", () => {
            jumpToEditorLine(parseInt(row.dataset.line, 10), parseInt(row.dataset.col, 10));
        });
    });
    if (typeof refreshQuickFixes === "function") refreshQuickFixes();
}

function jumpToEditorLine(lineNumber, column = 1) {
    const lines = el.codeTextarea.value.split("\n");
    let offset = 0;
    for (let i = 0; i < Math.min(lineNumber - 1, lines.length); i++) {
        offset += lines[i].length + 1;
    }
    offset += Math.max(0, Math.min(column - 1, (lines[lineNumber - 1] || "").length));
    el.codeTextarea.focus();
    el.codeTextarea.setSelectionRange(offset, offset);
    el.codeScroller.scrollTop = Math.max(0, (lineNumber - 4) * 22);
    updateCursorStatus();
}
