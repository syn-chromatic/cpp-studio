"use strict";
// Responsive layout behaviour: phone panes, file drawer, wrapping tabs, header fitting, popovers.

// phones: draggable/collapsible panes, and the keyboard taking the output area's room
function initMobilePanes() {
    // ---- mobile: draggable / collapsible panes ----
    const mob = () => window.matchMedia("(max-width: 768px)").matches;
    const ws = $("workspace"), term = document.querySelector(".terminal-pane"), pp = $("problemPane"), ppBar = $("ppBar");
    function barDrag(bar, onDrag, onTap) {
        let sy = 0, moved = false, on = false;
        bar.addEventListener("pointerdown", (e) => { on = true; moved = false; sy = e.clientY; try { bar.setPointerCapture(e.pointerId); } catch (_) {} });
        bar.addEventListener("pointermove", (e) => { if (!on) return; if (Math.abs(e.clientY - sy) > 6) moved = true; if (moved) onDrag(e.clientY); });
        bar.addEventListener("pointerup", () => { if (on && !moved) onTap(); on = false; });
        bar.addEventListener("pointercancel", () => { on = false; });
    }
    barDrag($("splitResizer"), (y) => {
        if (!mob()) return;
        const r = ws.getBoundingClientRect();
        const h = Math.max(34, Math.min(r.height - 150, r.bottom - y - 9));
        term.style.setProperty("--term-h", h + "px");
        term.classList.remove("collapsed");
    }, () => { if (mob()) term.classList.toggle("collapsed"); });
    barDrag(ppBar, (y) => {
        if (!mob()) return;
        const r = ws.getBoundingClientRect();
        const h = Math.max(0, Math.min(r.height - 200, y - r.top - 15));
        if (h < 40) { pp.classList.add("collapsed"); ppBar.classList.add("collapsed"); }
        else { pp.classList.remove("collapsed"); ppBar.classList.remove("collapsed"); pp.style.setProperty("--pp-h", h + "px"); }
    }, () => {
        const c = pp.classList.toggle("collapsed"); ppBar.classList.toggle("collapsed", c);
        if (!c && pp.getBoundingClientRect().height < 60) pp.style.removeProperty("--pp-h");
    });
    // keyboard open (editor focused on a phone): hide the output area so the editor gets the room
    const vv = window.visualViewport;
    const syncVV = () => {
        if (!vv) return;
        document.documentElement.style.setProperty("--vvh", vv.height + "px");
        if (document.body.classList.contains("kb-open")) window.scrollTo(0, 0);
    };
    if (vv) { vv.addEventListener("resize", syncVV); vv.addEventListener("scroll", syncVV); }
    el.codeTextarea.addEventListener("focus", () => { if (!mob()) return; syncVV(); document.body.classList.add("kb-open"); });
    el.codeTextarea.addEventListener("blur", () => document.body.classList.remove("kb-open"));
    const expandTerm = () => term.classList.remove("collapsed");
    document.querySelector(".panel-tabs").addEventListener("click", expandTerm);
    $("runBtn").addEventListener("click", expandTerm);
    $("runTestsBtn").addEventListener("click", expandTerm);
}

// phones/narrow screens: the "Files" button slides the file explorer out
function initExplorerDrawer() {
    const explorer = document.querySelector(".explorer");
    // phones/narrow screens: a "Files" button in the editor header slides the explorer out
    const filesBtn = document.createElement("button");
    filesBtn.className = "files-btn"; filesBtn.type = "button"; filesBtn.title = "Show your files";
    filesBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span>Files</span>';
    document.querySelector(".tab-bar").insertBefore(filesBtn, document.querySelector(".active-tab"));
    const setExplorer = (on) => {
        const hd = document.querySelector("header.topbar");
        explorer.style.top = (hd ? hd.getBoundingClientRect().bottom : 44) + "px";
        document.body.classList.toggle("explorer-open", on);
    };
    filesBtn.addEventListener("click", () => setExplorer(!document.body.classList.contains("explorer-open")));
    // tapping anywhere outside the open drawer closes it (adding/removing files inside keeps it open)
    document.addEventListener("pointerdown", (e) => {
        if (!document.body.classList.contains("explorer-open")) return;
        if (explorer.contains(e.target) || filesBtn.contains(e.target) || e.target.closest(".confirm-pop") || e.target.closest(".file-menu")) return;
        setExplorer(false);
    }, true);
    explorer.querySelector(".explorer-body").addEventListener("click", (e) => {
        if (e.target.closest(".file-item") && !e.target.closest("[data-menu]") && !e.target.closest(".fx-input")) document.body.classList.remove("explorer-open");
    });
}

// panel tabs: mark the first tab of each row and whether the strip wrapped
function initPanelTabRows() {
    // panel tabs: mark the first tab of each row and whether the strip wrapped onto two rows
    const tabList = document.querySelector(".panel-tab-list"), tabBar = document.querySelector(".panel-tabs");
    const syncTabRows = () => {
        const tabs = [...tabList.querySelectorAll(".panel-tab")].filter((t) => t.offsetParent);
        let lastTop = null, rows = 0;
        tabs.forEach((t) => { const top = t.offsetTop; const start = lastTop === null || top > lastTop + 4; t.classList.toggle("row-start", start); if (start) rows++; lastTop = top; });
        tabBar.classList.toggle("wrapped", rows > 1);
    };
    if (window.ResizeObserver) new ResizeObserver(syncTabRows).observe(tabList);
    window.addEventListener("resize", syncTabRows);
    new MutationObserver(syncTabRows).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    syncTabRows();
}

// editor header: hide the shortcut hint, then button labels, only when they don't fit
function initHeaderFit() {
    // editor header: drop the shortcut hint, then the button labels, only when they really do not fit.
    // Decided from natural widths (measured with everything shown), so the result can't flip back and forth.
    const filesBtn = document.querySelector(".files-btn"); // made by initExplorerDrawer
    const hBar = document.querySelector(".tab-bar"), hActs = hBar.querySelector(".tab-actions"), hTab = hBar.querySelector(".active-tab");
    let fitting = false;
    const fitHeader = () => {
        if (fitting) return;
        fitting = true;
        // measure the file name at its full natural width (never squeezed), then decide
        hTab.style.flexShrink = "0";
        hBar.classList.remove("nohint", "compact");
        const avail = hBar.clientWidth - parseFloat(getComputedStyle(hBar).paddingRight) - 2 - (filesBtn.offsetParent ? filesBtn.getBoundingClientRect().width + 8 : 0);
        const tabW = Math.ceil(hTab.getBoundingClientRect().width);
        const full = hActs.scrollWidth;
        hBar.classList.add("nohint");
        const noHint = hActs.scrollWidth;
        if (tabW + full <= avail) hBar.classList.remove("nohint");
        else if (tabW + noHint > avail) hBar.classList.add("compact");
        hTab.style.flexShrink = ""; // only matters when even the icons don't fit: then the name gets "…"
        requestAnimationFrame(() => { fitting = false; });
    };
    if (window.ResizeObserver) { let lastW = -1; new ResizeObserver(() => { const w = hBar.clientWidth; if (w !== lastW) { lastW = w; fitHeader(); } }).observe(hBar); }
    new MutationObserver(fitHeader).observe($("activeTabTitle"), { childList: true, characterData: true, subtree: true });
    new MutationObserver(fitHeader).observe($("modifiedDot"), { attributes: true, attributeFilter: ["class"] }); // the unsaved dot changes the name width
    fitHeader();
}

// the compiler status pill's popover
function initStatusPopover() {
    const pill = document.querySelector(".toolchain-pill");
    const pop = document.createElement("div"); pop.className = "status-pop hidden"; document.body.appendChild(pop);
    let popTimer = 0;
    const fillPop = () => {
        const st = toolchain.state;
        const pct = el.headerPctBadge.textContent;
        pop.textContent = el.toolchainLabel.textContent + (st === "loading" ? " (" + pct + ")" : "");
        if (st === "idle" || st === "failed" || (st !== "ready" && st !== "loading")) {
            const b = document.createElement("button");
            b.textContent = st === "failed" ? "Retry load" : "Load compiler";
            b.addEventListener("click", (e) => { e.stopPropagation(); closePop(); el.preloadBtn.click(); });
            pop.appendChild(b);
        }
    };
    const closePop = () => { pop.classList.add("hidden"); clearInterval(popTimer); };
    pill.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!pop.classList.contains("hidden")) { closePop(); return; }
        fillPop();
        const r = pill.getBoundingClientRect();
        pop.classList.remove("hidden");
        pop.style.top = (r.bottom + 8) + "px";
        pop.style.left = Math.max(6, Math.min(r.left, window.innerWidth - pop.offsetWidth - 6)) + "px";
        clearInterval(popTimer);
        popTimer = setInterval(() => { if (toolchain.state === "loading" || toolchain.state === "ready") fillPop(); }, 400);
    });
    document.addEventListener("click", closePop);
}

// ‹ › scroll arrows of the problem grid
function initProblemGridArrows() {
    const gridEl = $("problemGrid"), gp = $("gridPrev"), gn = $("gridNext");
    const syncArrows = () => { gp.disabled = gridEl.scrollLeft <= 2; gn.disabled = gridEl.scrollLeft + gridEl.clientWidth >= gridEl.scrollWidth - 2; };
    gp.addEventListener("click", () => gridEl.scrollBy({ left: -gridEl.clientWidth * 0.75, behavior: "smooth" }));
    gn.addEventListener("click", () => gridEl.scrollBy({ left: gridEl.clientWidth * 0.75, behavior: "smooth" }));
    gridEl.addEventListener("scroll", syncArrows);
    window.addEventListener("resize", syncArrows);
    new MutationObserver(() => setTimeout(syncArrows, 50)).observe(gridEl, { childList: true });
}

// first-visit hint pointing at Problems mode
function initModeHint() {
    const hint = $("modeHint");
    const dismissHint = () => { hint.classList.add("hidden"); lsSet("cppstudio.hint", "1"); };
    if (!lsGet("cppstudio.hint") && appMode === "studio" && lsGet("cppstudio.mode") !== "problems") hint.classList.remove("hidden");
    hint.addEventListener("click", (e) => { dismissHint(); if (!e.target.closest(".x")) setMode("problems"); });
    $("modeProblems").addEventListener("click", dismissHint);
}
