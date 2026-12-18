"use strict";
// Opening a problem and switching between Studio and Problems.
// ---------- open a problem / switch modes ----------
async function openProblem(lab, id) {
    if (!problemsIndex) return;
    if (testRun && !testRun.finished) { showToast("Stop the running tests first", "info"); return; }
    if (phase === "running" || phase === "compiling") { showToast("Stop the current run first", "info"); return; }
    const labEntry = problemsIndex.labs.find((l) => l.id === lab) || problemsIndex.labs[0];
    const entry = labEntry.problems.find((q) => q.id === id) || labEntry.problems[0];
    let p;
    try { p = await fetchJSON(PROBLEMS_BASE + entry.path + "/problem.json"); }
    catch (err) {
        showNotice("problems-load", "error", `<strong>Could not load the problem:</strong> ${escapeHtml(err.message)}`, [{ label: "Dismiss", fn: () => clearNotice("problems-load") }]);
        return;
    }
    clearNotice("problems-load");
    saveProblemCode();
    p._base = PROBLEMS_BASE + entry.path + "/";
    p.uid = p.uid || entry.uid || labEntry.id + "/" + entry.id;
    p._fp = fingerprint(p);
    p._cache = {};
    currentProblem = p;
    curLab = labEntry.id;
    openTest = -1;
    testResults = p.tests.cases.map(() => ({ status: "idle" }));
    lsSet("cppstudio.last", labEntry.id + "/" + entry.id);
    const saved = getSavedCode(p.uid);
    el.codeTextarea.value = saved ? saved.code : starterFor(p);
    editorUid = p.uid;
    codeHist.use("p:" + p.uid);
    if (saved && saved.fp && saved.fp !== p._fp) showToast("This problem was updated since your code was saved. Check the statement again.", "info");
    el.stdinInput.value = "";
    el.stdinInput.dispatchEvent(new Event("input"));
    stdinHist.reset();
    el.execMetaBar.classList.add("hidden");
    el.outputConsole.innerHTML = `<span style="color:var(--text-muted);">Problem ${escapeHtml(p.id)} loaded.<span class="oc-gap"></span><strong style="color:var(--accent-green-hover);">Run (Ctrl+Enter)</strong> runs your code with the Stdin tab.<span class="oc-gap"></span><strong style="color:var(--accent-green-hover);">Run all tests</strong> checks every test.</span>`;
    diagnostics = [];
    checkState = "off";
    handleCodeInput();
    el.modifiedDot.classList.add("hidden");
    renderNav();
    renderStatement();
    renderStdinPresets();
    renderTests();
}

async function setMode(mode) {
    if (mode === appMode) return;
    if (phase === "running" || phase === "compiling" || (testRun && !testRun.finished)) { showToast("Stop the current run first", "info"); return; }
    if (mode === "problems") {
        if (!problemsIndex) {
            try { await ensureIndex(); }
            catch (err) {
                showNotice("problems-load", "error", `<strong>Problems mode is unavailable:</strong> ${escapeHtml(err.message)}`, [{ label: "Dismiss", fn: () => clearNotice("problems-load") }]);
                return;
            }
        }
        clearNotice("problems-load");
        saveStudioIfChanged(); // don't leave the last keystrokes only in memory
        studioState = { file: activeFile, code: el.codeTextarea.value, stdin: el.stdinInput.value, editorWidth: $("editorPane").style.width };
        if (!window.matchMedia("(max-width: 900px)").matches) $("editorPane").style.width = "44%";
        appMode = "problems";
        document.body.classList.add("mode-problems");
        $("modeProblems").classList.add("active"); $("modeStudio").classList.remove("active");
        const last = (lsGet("cppstudio.last") || "1/1.0").split("/");
        const lab = parseInt(last[0], 10) || 1;
        await openProblem(lab, last.slice(1).join("/"));
    } else {
        saveProblemCode();
        editorUid = null;
        appMode = "studio";
        document.body.classList.remove("mode-problems");
        $("modeStudio").classList.add("active"); $("modeProblems").classList.remove("active");
        $("editorPane").style.width = studioState.editorWidth;
        projectBuffers[studioState.file] = studioState.code;
        el.codeTextarea.value = studioState.code;
        codeHist.use(studioState.file);
        el.stdinInput.value = studioState.stdin;
        el.stdinInput.dispatchEvent(new Event("input"));
        stdinHist.reset();
        $("stdinTabLabel").textContent = "Stdin";
        $("stdinLabel").innerHTML = stdinLabelHtml(false);
        $("stdinPresets").innerHTML = "";
        const act = document.querySelector(".panel-tab.active");
        if (act && act.dataset.panel === "tests") switchPanel("output");
        el.outputConsole.innerHTML = `<span style="color:var(--text-muted);">[C++ Studio] Studio mode.<span class="oc-gap"></span>Press <strong style="color:var(--accent-green-hover);">Run (Ctrl+Enter)</strong> to compile and execute ${cppStdName()} locally in your browser.</span>`;
        el.execMetaBar.classList.add("hidden");
        diagnostics = [];
        checkState = "off";
        handleCodeInput();
        el.modifiedDot.classList.add("hidden");
    }
    lsSet("cppstudio.mode", mode);
}

// ---------- problem index + one-time move of old saves (keyed by lab/number) to permanent uids ----------
async function ensureIndex() {
    if (problemsIndex) return problemsIndex;
    const idx = await fetchJSON(PROBLEMS_BASE + "index.json");
    problemsIndex = idx;
    let old = {};
    try { old = JSON.parse(lsGet("cppstudio.progress.v1") || "{}") || {}; } catch (_) {}
    idx.labs.forEach((l) => l.problems.forEach((e) => {
        if (!e.uid) return;
        const k = l.id + "/" + e.id;
        if (old[k] && !progress[e.uid]) progress[e.uid] = old[k];
        const oc = lsGet("cppstudio.code." + k);
        if (oc !== null) {
            if (lsGet(PCODE + e.uid) === null) lsSet(PCODE + e.uid, JSON.stringify({ code: oc, t: Date.now() }));
            try { localStorage.removeItem("cppstudio.code." + k); } catch (_) {}
        }
    }));
    if (Object.keys(old).length) { saveProgress(); try { localStorage.removeItem("cppstudio.progress.v1"); } catch (_) {} }
    return idx;
}
