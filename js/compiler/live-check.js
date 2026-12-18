"use strict";
// Live error checking while you type.
// ---- live error checking (clang -fsyntax-only in the background) ----
let checkTimer = null;
let checkBusy = false;
let checkDirty = false;
let pchTimer = null;
let pchBuilding = false;

// After a check that had to parse the headers from scratch, build a precompiled header for this
// file's #include lines once the user pauses (one-time cost, then checks are several times faster).
function schedulePchBuild(prelude) {
    clearTimeout(pchTimer);
    pchTimer = setTimeout(() => {
        if (toolchain.state !== "ready" || !toolchain.worker || pchBuilding || checkBusy || (phase !== "idle" && phase !== "waiting")) return;
        pchBuilding = true;
        setCheckStatus();
        toolchain.worker.postMessage({ type: "buildPch", prelude, std: cppStd() });
    }, 1500);
}

let checkedKey = ""; // file + code that the current diagnostics were computed for
// standard + file + code: one key format everywhere, so a finished check is recognised as current
function checkKeyFor(file, code) { return cppStd() + "\u0000" + file + "\u0000" + code; }
function checkKeyNow() { return checkKeyFor(activeFile, el.codeTextarea.value); }
// Makes sure the code on screen has been checked: if the last applied check was for a different
// version (edited while a build/check was busy, a check was dropped, ...), check again.
function ensureChecked() {
    if (toolchain.state !== "ready" || checkBusy || phase === "compiling" || checkState === "failed") return;
    if (checkKeyNow() !== checkedKey) scheduleCheck(150);
}
function scheduleCheck(delay = 700) {
    clearTimeout(checkTimer);
    if (!settings.liveErrors) return;
    if (toolchain.state !== "ready") return;
    checkTimer = setTimeout(runCheck, delay);
}

async function runCheck() {
    if (toolchain.state !== "ready") return;
    if (checkBusy || phase === "compiling") { checkDirty = true; return; }
    checkBusy = true;
    checkDirty = false;
    checkState = "checking";
    setCheckStatus();
    const code = el.codeTextarea.value;
    const file = activeFile;
    const res = await compileRequest("check", file, code);
    checkBusy = false;
    if (res.cancelled) { setCheckStatus(); scheduleCheck(1000); return; }
    if (res.internal) {
        checkState = "failed";
        showNotice("check-failed", "warn", `<strong>Live error checking failed:</strong> ${escapeHtml(res.stderr)}`);
        syncDiagnosticsUI();
    } else if (file === activeFile && code === el.codeTextarea.value) {
        clearNotice("check-failed");
        const diags = parseClangDiagnostics(res.stderr, file, code);
        if (res.pch === "missing" && res.prelude) schedulePchBuild(res.prelude);
        // compiles cleanly: also check that every standard name has its header (see header-check.js),
        // and show both together so those underlines don't blink off and on with every check
        const extra = diags.some((d) => d.severity === "error") ? [] : await findMissingHeaders(file, code);
        if (file === activeFile && code === el.codeTextarea.value) setDiagnostics(diags.concat(extra), code);
        else checkDirty = true;
    } else {
        checkDirty = true;
    }
    if (checkDirty) scheduleCheck(150);
    else ensureChecked();
}
