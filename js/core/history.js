"use strict";
// Undo/redo history for text boxes, and the small confirm popup.
// =================================================================
// 10. FILE SWITCHING, RESIZER & EVENT WIRING
// =================================================================
// Undo/redo history (20 steps) for a textarea. Keyed so each file/problem has its own.
function makeHistory(ta, onApply) {
    const MAX = 20, maps = new Map();
    let cur = null;
    const snap = () => ({ v: ta.value, s: ta.selectionStart, e: ta.selectionEnd });
    const trim = (h) => { while (h.st.length > MAX + 1) { h.st.shift(); h.i--; } };
    function use(key) {
        let h = maps.get(key);
        if (!h) { h = { st: [snap()], i: 0, t: 0 }; maps.set(key, h); }
        cur = h;
        if (h.st[h.i].v !== ta.value) { h.st.length = h.i + 1; h.st.push(snap()); h.i++; trim(h); }
        notify();
    }
    function check() {
        if (!cur) use("default");
        const h = cur, top = h.st[h.i];
        if (ta.value === top.v) return;
        const now = Date.now();
        h.st.length = h.i + 1;
        if (h.i > 0 && now - h.t < 700) h.st[h.i] = snap();
        else { h.st.push(snap()); h.i++; trim(h); }
        h.t = now;
        notify();
    }
    function apply(st) { ta.value = st.v; ta.setSelectionRange(st.s, st.e); onApply(); notify(); }
    function undo() { check(); if (!cur || cur.i <= 0) return; cur.i--; cur.t = 0; apply(cur.st[cur.i]); }
    function redo() { check(); if (!cur || cur.i >= cur.st.length - 1) return; cur.i++; cur.t = 0; apply(cur.st[cur.i]); }
    function reset() { if (!cur) use("default"); cur.st = [snap()]; cur.i = 0; cur.t = 0; notify(); }
    function drop(key) { maps.delete(key); }
    function breakStep() { if (cur) cur.t = 0; }
    function rekey(a, b) { if (maps.has(a)) { maps.set(b, maps.get(a)); maps.delete(a); } }
    const api = { onState: null };
    function canUndo() { return !!cur && (cur.i > 0 || ta.value !== cur.st[cur.i].v); }
    function canRedo() { return !!cur && cur.i < cur.st.length - 1 && ta.value === cur.st[cur.i].v; }
    function notify() { if (api.onState) api.onState(canUndo(), canRedo()); }
    ta.addEventListener("input", check);
    ta.addEventListener("beforeinput", (e) => {
        if (e.inputType === "historyUndo") { e.preventDefault(); undo(); }
        else if (e.inputType === "historyRedo") { e.preventDefault(); redo(); }
    });
    ta.addEventListener("keydown", (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
        else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
    });
    return Object.assign(api, { use, check, undo, redo, reset, drop, rekey, breakStep, canUndo, canRedo, notify });
}

// Small confirmation popover anchored under a button
function confirmPop(anchor, html, okLabel, onOk, danger) {
    document.querySelectorAll(".confirm-pop").forEach((x) => x.remove());
    const pop = document.createElement("div");
    pop.className = "confirm-pop" + (danger ? " danger" : "");
    pop.innerHTML = `<div class="cp-msg">${html}</div><div class="cp-actions"><button class="cp-cancel">Cancel</button><button class="cp-ok">${escapeHtml(okLabel)}</button></div>`;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = (r.bottom + 8) + "px";
    pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, window.innerWidth - pop.offsetWidth - 8)) + "px";
    const close = () => { pop.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", onKey, true); };
    const outside = (e) => { if (!pop.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } else if (e.key === "Enter") { e.preventDefault(); close(); onOk(); } };
    pop.querySelector(".cp-cancel").addEventListener("click", close);
    pop.querySelector(".cp-ok").addEventListener("click", () => { close(); onOk(); });
    setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", onKey, true); pop.querySelector(".cp-ok").focus(); }, 0);
}
window.confirmPop = confirmPop;
