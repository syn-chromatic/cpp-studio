"use strict";
// The Run and Compile buttons.
// =================================================================
// 9. COMPILE & RUN
// =================================================================
function showCompileFailure(text, compileMs, label) {
    el.statusBar.classList.add("error-state");
    updateProgressUI({ step: 3, percent: 100, text: `Compilation failed (${compileMs}ms)`, state: "error" });
    el.execMetaBar.classList.remove("hidden");
    el.execStatusBadge.innerHTML = `<span style="color:var(--danger);">&#10005; Compilation Failed</span>`;
    el.execBackendBadge.textContent = label;
    el.execWasmSizeBadge.classList.add("hidden");
    el.execCompileTime.textContent = `Compile: ${compileMs}ms`;
    el.execRunTime.textContent = "Run: 0ms";
    el.execExitCode.textContent = "Exit: 1";
    el.outputConsole.innerHTML = `<div style="color:var(--danger); font-weight:700; margin-bottom:6px;">[${cppStdName()} Compilation Error]</div><div style="color:var(--msg-red-1); background:var(--msg-red-2); border:1px solid var(--msg-red-3); padding:10px; border-radius:5px;">${escapeHtml(text)}</div>`;
}

async function compileAndRun(compileOnly = false) {
    if (phase === "loading" || phase === "compiling" || phase === "running") return;
    if (session && !session.finished) { try { session.worker.terminate(); } catch (_) {} }
    session = null;
    interactiveSession = { lines: [], eof: false };
    cachedBuild = null;
    switchPanel("build");
    el.execMetaBar.classList.add("hidden");
    el.downloadWasmBtn.disabled = true;
    el.statusBar.classList.remove("error-state");
    clearNotice("run-stuck");
    clearNotice("compile-slow");
    setPhase("idle");

    const code = el.codeTextarea.value;
    const file = activeFile;
    const stdinStr = el.stdinInput.value;

    if (toolchain.state !== "ready") {
        el.outputConsole.innerHTML = `<span style="color:var(--accent-sky);">Loading the C++ compiler (Clang/LLVM for WebAssembly)...</span>`;
        const ok = await ensureToolchain(() => compileAndRun(compileOnly));
        if (ok === null) {
            el.outputConsole.innerHTML = `<span style="color:var(--msg-amber-1);">Waiting for your OK to download the compiler (see the message above).</span>`;
            return;
        }
        if (!ok) {
            if (phase === "loading") setPhase("idle");
            if (toolchain.lastError) {
                el.outputConsole.innerHTML = `<div style="color:var(--danger);">The compiler could not be loaded, so nothing was compiled or run.<span class="oc-gap"></span>See the message at the top of the page.</div>`;
            }
            return;
        }
        if (code !== el.codeTextarea.value || file !== activeFile) {
            setPhase("idle");
            showToast("The code changed while the compiler was loading. Press Run again.", "info");
            return;
        }
    }

    setPhase("compiling");
    updateProgressUI({ step: 3, percent: 40, text: `Stage 3/4: Compiling and linking ${file}...` });
    el.outputConsole.innerHTML = `<span style="color:var(--accent-sky);">Compiling ${escapeHtml(file)} with clang++ -std=${cppStd()} -Wall -Wextra -O2...</span>`;
    const t0 = performance.now();
    const res = await compileRequest("build", file, code);
    const compileMs = Math.round(performance.now() - t0);
    clearNotice("compile-slow");
    if (res.cancelled) {
        if (phase === "compiling") setPhase("idle");
        return;
    }

    let diags = [];
    if (!res.internal && file === activeFile && code === el.codeTextarea.value) {
        diags = parseClangDiagnostics(res.stderr, file, code);
        setDiagnostics(diags, code);
    }
    if (checkDirty) scheduleCheck(150);
    // it built: still stop if a standard name's header isn't included (iRunner would fail)
    if (res.ok) {
        const missing = await findMissingHeaders(file, code);
        if (missing.length) {
            if (file === activeFile && code === el.codeTextarea.value) setDiagnostics(diags.concat(missing), code);
            showCompileFailure(missingHeaderText(file, missing), compileMs, "clang++ -std=" + cppStd());
            setPhase("idle");
            return;
        }
    }

    if (!res.ok) {
        const text = res.internal
            ? "Internal compiler failure: " + res.stderr + (/memory|RangeError|allocation/i.test(res.stderr) ? "\n\nThe device ran out of memory while compiling. Close other tabs/apps or use a desktop browser." : "")
            : (res.stderr.trim() || "Compilation failed.");
        showCompileFailure(text, compileMs, "clang++ -std=" + cppStd());
        setPhase("idle");
        return;
    }

    lastCompiledWasm = res.wasm;
    el.downloadWasmBtn.disabled = false;
    cachedBuild = { code, file, wasm: res.wasm, compileMs, compileStderr: res.stderr };

    if (compileOnly) {
        updateProgressUI({ step: 3, percent: 100, text: `Compiled main.wasm (${formatBytes(res.wasm.byteLength)}) in ${compileMs}ms`, state: "done" });
        setRunMeta(`<span style="color:var(--accent-sky);">&#10003; Compiled</span>`, "Exit: 0", 0);
        el.execRunTime.textContent = "Run: 0ms";
        const warn = res.stderr.trim()
            ? `<div style="color:var(--msg-amber-1); background:var(--msg-orange-2); border:1px solid var(--msg-orange-3); padding:8px; border-radius:5px; margin:8px 0; font-size:12px;">${escapeHtml(res.stderr.trim())}</div>`
            : "";
        el.outputConsole.innerHTML = `<span style="color:var(--msg-green-2);">[Build Succeeded]</span> Generated <code style="color:var(--msg-purple-1);">main.wasm</code> (${formatBytes(res.wasm.byteLength)}) in ${compileMs}ms.${warn}\nUse <strong style="color:var(--msg-purple-1);">.wasm</strong> in the toolbar to download the binary.`;
        setPhase("idle");
        return;
    }

    startRun(cachedBuild, stdinStr);
}
