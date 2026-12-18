"use strict";
// Wiring of Problems mode (buttons, tests, input picker, sync between tabs, Reset).

// loads progress, wires Problems mode and reopens it if it was open last time
function initProblems() {
    try { progress = JSON.parse(lsGet(PROG_KEY) || "{}") || {}; } catch (_) { progress = {}; }
    initBackup();
    $("modeStudio").addEventListener("click", () => setMode("studio"));
    $("modeProblems").addEventListener("click", () => setMode("problems"));
    $("runTestsBtn").addEventListener("click", () => {
        if (!$("runTestsBtn").classList.contains("is-stop")) { runAllTests(); return; }
        if (testRun && !testRun.finished) cancelTests(); else stopCurrent();
    });
    // lab dropdown and the marks legend (both close on a click elsewhere or Escape)
    const labMenu = $("labTabs"), labBtn = $("labBtn"), legend = $("pnLegend"), infoBtn = $("pnInfoBtn");
    infoBtn.innerHTML = ICONS.info;
    const closePops = () => {
        labMenu.classList.add("hidden"); labBtn.setAttribute("aria-expanded", "false");
        legend.classList.add("hidden"); infoBtn.setAttribute("aria-expanded", "false");
    };
    labBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = labMenu.classList.contains("hidden");
        closePops();
        if (open) { labMenu.classList.remove("hidden"); labBtn.setAttribute("aria-expanded", "true"); }
    });
    infoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = legend.classList.contains("hidden");
        closePops();
        if (open) { legend.classList.remove("hidden"); infoBtn.setAttribute("aria-expanded", "true"); }
    });
    document.addEventListener("click", (e) => { if (!e.target.closest(".lab-pick") && !e.target.closest(".pn-info-wrap")) closePops(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePops(); });
    labMenu.addEventListener("click", (e) => {
        const b = e.target.closest("[data-lab]");
        if (!b) return;
        curLab = parseInt(b.dataset.lab, 10);
        closePops();
        renderNav();
    });
    $("problemGrid").addEventListener("click", (e) => {
        const b = e.target.closest("[data-id]");
        if (b) openProblem(curLab, b.dataset.id);
    });
    $("testsWrap").addEventListener("click", (e) => {
        const use = e.target.closest("[data-useinput]");
        if (use) {
            const i = parseInt(use.dataset.useinput, 10);
            getCase(i).then((c) => { setStdin(c.input); showToast("Test input copied to the Stdin tab", "info"); });
            return;
        }
        const row = e.target.closest(".test-row");
        if (row) { const i = parseInt(row.dataset.i, 10); openTest = openTest === i ? -1 : i; renderTests(); }
    });
    $("stdinPresets").addEventListener("click", (e) => {
        const b = e.target.closest(".sp-arrow");
        if (!b || !currentProblem || !presetList.length) return;
        const n = presetList.length, step = parseInt(b.dataset.step, 10);
        const v = normInput(el.stdinInput.value);
        const cur = v ? presetFrom : -1;    // custom: carry on from the last preset; empty: start at either end
        choosePreset(cur < 0 ? (step > 0 ? 0 : n - 1) : (cur + step + n) % n);
    });
    $("stdinPresets").addEventListener("change", (e) => {
        if (!e.target.classList.contains("sp-select")) return;
        const v = e.target.value;
        if (v === "none") choosePreset(-1);
        else if (v !== "custom") choosePreset(parseInt(v, 10));
    });
    el.stdinInput.addEventListener("input", () => { if (appMode === "problems") syncPresetPicker(); });
    window.addEventListener("resize", () => { if (appMode === "problems") syncPresetPicker(); });
    // every edit (typing, auto-indent, brackets, Format, suggestions, undo/redo...) saves; loading a problem doesn't
    // another tab saved progress or this problem's code: take it in
    window.addEventListener("storage", (e) => {
        if (!e.key || !e.newValue) return;
        if (e.key === PROG_KEY) {
            try { mergeProgress(JSON.parse(e.newValue)); } catch (_) { return; }
            if (problemsIndex) renderNav();
        } else if (appMode === "problems" && currentProblem && editorUid === currentProblem.uid && e.key === PCODE + currentProblem.uid) {
            const v = getSavedCode(currentProblem.uid);
            if (v && v.code !== el.codeTextarea.value) {
                const a = el.codeTextarea.selectionStart;
                el.codeTextarea.value = v.code;
                el.codeTextarea.setSelectionRange(Math.min(a, v.code.length), Math.min(a, v.code.length));
                handleCodeInput();
            }
        }
    });
    el.codeTextarea.addEventListener("codechange", () => {
        if (appMode !== "problems" || !currentProblem || editorUid !== currentProblem.uid) return;
        const saved = getSavedCode(currentProblem.uid), code = el.codeTextarea.value;
        if (saved ? saved.code === code : code === starterFor(currentProblem)) return;
        saveProblemCode();
    });
    // Reset restores the problem's starter code in Problems mode
    document.querySelector(".tab-actions").addEventListener("click", (e) => {
        if (appMode !== "problems" || !e.target.closest("#resetBtn")) return;
        e.stopPropagation();
        if (!currentProblem) return;
        confirmPop($("resetBtn"), `Reset <b>${escapeHtml(currentProblem.title)}</b> to the starter code? Your code for this problem will be replaced.`, "Reset", doProblemReset);
    }, true);
    function doProblemReset() {
        el.codeTextarea.value = starterFor(currentProblem);
        saveProblemCode();
        diagnostics = [];
        checkState = "off";
        handleCodeInput();
        el.modifiedDot.classList.add("hidden");
        showToast("Reset to the starter code (Ctrl+Z to undo)", "info");
    }
    if (lsGet("cppstudio.mode") === "problems") setMode("problems");
}
