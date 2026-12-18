"use strict";
// Squiggle tooltips, the Problems list and error counts.
// ---- hover / tap tooltip for underlined code ----
let tipTimer = null;
let tipKey = "";
let charWCache = { font: "", w: 8.4 };

function getCharWidth() {
    const font = getComputedStyle(el.highlightLayer).font;
    if (charWCache.font !== font) {
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = font;
        charWCache = { font, w: ctx.measureText("MMMMMMMMMM").width / 10 };
    }
    return charWCache.w;
}

function diagnosticsAtPoint(clientX, clientY, slack) {
    const rect = el.codeTextarea.getBoundingClientRect(); // already includes scroll offset
    const x = clientX - rect.left - 12;
    const y = clientY - rect.top - 12;
    if (x < 0 || y < 0) return [];
    const line = Math.floor(y / 22) + 1;
    const col = Math.floor(x / getCharWidth()) + 1;
    return diagnostics.filter((d) => d.line === line && col >= d.col - slack && col < d.col + Math.max(1, d.len || 1) + slack);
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
    el.diagTooltip.classList.add("hidden");
}

function showDiagTooltip(hits, clientX, clientY) {
    const seen = new Set();
    const unique = hits.filter((d) => {
        const k = d.severity + d.message;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
    const hasErr = unique.some((d) => d.severity === "error");
    const tip = el.diagTooltip;
    tip.className = "diag-tooltip " + (hasErr ? "err" : "warn");
    tip.innerHTML = unique.map((d) =>
        `<div class="dt-item"><span class="dt-sev ${d.severity === "error" ? "err" : "warn"}">${d.severity}</span>${escapeHtml(d.message)}` +
        (d.notes || []).map((n) => `<div class="dt-note">note: ${escapeHtml(n)}</div>`).join("") +
        (typeof fixButtonsFor === "function" ? fixButtonsFor(d) : "") +
        `<div class="dt-src">${escapeHtml(d.source)} &middot; Ln ${d.line}, Col ${d.col}</div></div>`
    ).join("");
    const s = tip.parentElement.getBoundingClientRect();
    let left = clientX - s.left + 12;
    let top = clientY - s.top + 20;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    if (left + w > s.width - 4) left = Math.max(4, s.width - w - 4);
    if (top + h > s.height - 4) top = Math.max(4, clientY - s.top - h - 10);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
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
