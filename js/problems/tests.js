"use strict";
// The Tests tab: running every test and showing the results.
// ---------- tests panel ----------
const ST = {
    idle: ["Not run", "#5a5a60"], running: ["Running...", "#38bdf8"], pass: ["Passed", "#4ec27a"],
    wrong: ["Wrong answer", "#ff6b6b"], tle: ["Time limit exceeded", "#e5b43c"], crash: ["Runtime error", "#ff6b6b"], error: ["Error", "#ff6b6b"], cancelled: ["Not run", "#5a5a60"]
};
function diffBlock(text, otherLines) {
    const lines = normLines(text).split("\n");
    return lines.slice(0, 60).map((l, i) => `<span class="${otherLines && otherLines[i] === l ? "ok" : "bad"}">${escapeHtml(l) || " "}</span>`).join("") + (lines.length > 60 ? "..." : "");
}
function plainBlock(text) {
    const lines = String(text).replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
    return escapeHtml(lines.slice(0, 60).join("\n")) + (lines.length > 60 ? "\n..." : "");
}
function renderTests(summaryNote) {
    const wrap = $("testsWrap");
    if (!currentProblem) { wrap.innerHTML = ""; return; }
    const p = currentProblem;
    const total = p.tests.cases.length;
    const passed = testResults.filter((r) => r.status === "pass").length;
    const ran = testResults.filter((r) => r.status !== "idle" && r.status !== "cancelled" && r.status !== "running").length;
    const firstBad = testResults.findIndex((r) => ["wrong", "tle", "crash", "error"].includes(r.status));
    let verdict = "Not run yet", vcol = "#858585";
    if (ran === total && passed === total) { verdict = `All ${total} tests passed`; vcol = "#4ec27a"; }
    else if (firstBad >= 0) { const r = testResults[firstBad]; verdict = `${ST[r.status][0]} on test ${firstBad + 1}`; vcol = ST[r.status][1]; }
    else if (ran > 0 || testResults.some((r) => r.status === "running")) { verdict = "Running..."; vcol = "#38bdf8"; }
    $("testsBadge").textContent = `${passed}/${total}`;
    const head = `<div class="tests-summary"><span class="tv" style="color:${vcol}">${escapeHtml(summaryNote || verdict)}</span><span style="color:var(--text-muted)">${passed} / ${total} passed &middot; limit ${escapeHtml(p.limits.time)} &middot; ${escapeHtml(p.limits.memory)}</span>` +
        (p.tests.origin === "generated" ? `<span class="tests-badge custom" title="${escapeHtml(p.tests.note)}">&#9888; Custom tests</span>` : `<span class="tests-badge">Original tests</span>`) + `</div>`;
    const rows = p.tests.cases.map((c, i) => {
        const r = testResults[i] || { status: "idle" };
        const st = ST[r.status] || ST.idle;
        let html = `<div class="test-row${openTest === i ? " open" : ""}" data-i="${i}"><span class="t-dot" style="background:${st[1]}"></span><b>${escapeHtml(c.name)}</b><span class="t-src">${escapeHtml(c.source)}</span><span class="t-sp"></span><span style="color:${st[1]}">${st[0]}</span><span class="t-time">${r.ms !== undefined ? r.ms + " ms" : ""}</span></div>`;
        if (openTest === i) {
            const cached = p._cache[i];
            if (!cached) { html += `<div class="test-detail"><span style="color:var(--text-muted)">Loading...</span></div>`; getCase(i).then(() => renderTests(summaryNote)).catch((e) => { p._cache[i] = { input: "", output: "(could not load: " + e.message + ")" }; renderTests(summaryNote); }); }
            else {
                const expLines = normLines(cached.output).split("\n");
                const gotLines = r.got !== undefined ? normLines(r.got).split("\n") : null;
                const got = r.got === undefined ? "" : `<div><div class="pp-lbl">Your output</div><pre class="td-pre">${diffBlock(r.got, expLines) || " "}</pre></div>`;
                html += `<div class="test-detail"><div><div class="pp-lbl">Input${p.io.type === "file" ? " (in.txt)" : ""}</div><pre class="td-pre">${plainBlock(cached.input)}</pre></div><div><div class="pp-lbl">Expected answer</div><pre class="td-pre">${gotLines ? diffBlock(cached.output, gotLines) : plainBlock(cached.output)}</pre></div>${got}` +
                    `<div class="td-actions"><button data-useinput="${i}">Use this input as STDIN</button>${r.msg ? `<span style="color:var(--msg-red-4)">${escapeHtml(r.msg)}</span>` : ""}${r.note ? `<span>${escapeHtml(r.note)}</span>` : ""}</div></div>`;
            }
        }
        return html;
    }).join("");
    wrap.innerHTML = head + rows;
}

function cancelTests() {
    if (!testRun || testRun.finished) return;
    testRun.finished = true;
    if (testRun.cancel) testRun.cancel();
    testResults = testResults.map((r) => (r.status === "running" ? { status: "idle" } : r));
    setPhase("idle");
    updateProgressUI({ step: 4, percent: 100, text: "Tests stopped", state: "done" });
    renderTests("Stopped");
}

function runOneTest(i, wasm) {
    return new Promise(async (resolve) => {
        const p = currentProblem;
        let c;
        try { c = await getCase(i); } catch (err) { resolve({ status: "error", msg: err.message }); return; }
        const fileMode = p.io.type === "file";
        const limit = p.limits.time_ms || 1000;
        let w;
        try { w = makeWorker("runnerWorkerSrc"); } catch (err) { resolve({ status: "error", msg: "Could not start the program runner: " + ((err && err.message) || err) }); return; }
        let stdout = "";
        let started = 0;
        let done = false;
        let timer = null;
        const finish = (r) => {
            if (done) return;
            done = true;
            clearTimeout(timer); clearTimeout(guard);
            try { w.terminate(); } catch (_) {}
            resolve(r);
        };
        const guard = setTimeout(() => finish({ status: "error", msg: "The program runner did not start." }), 20000);
        testRun.cancel = () => finish({ status: "cancelled" });
        w.onmessage = (e) => {
            const m = e.data;
            if (m.type === "started") {
                started = performance.now();
                clearTimeout(guard);
                timer = setTimeout(() => finish({ status: "tle", ms: limit, got: stdout, msg: `Stopped after ${limit} ms` }), limit);
            } else if (m.type === "out") {
                if (m.stream === "stdout") stdout += m.text;
                if (stdout.length > OUTPUT_LIMIT_CHARS) finish({ status: "wrong", ms: Math.round(performance.now() - started), got: stdout.slice(0, 4000), msg: "Output too large" });
            } else if (m.type === "done") {
                const ms = Math.max(1, Math.round(performance.now() - started));
                const got = fileMode ? ((m.files && m.files["out.txt"]) || "") : stdout;
                if (m.trap) finish({ status: "crash", ms, got, msg: "Program crashed: " + m.trap });
                else if (m.exitCode !== 0) finish({ status: "crash", ms, got, msg: "Exit code " + m.exitCode });
                else if (ms > limit) finish({ status: "tle", ms, got, msg: "Took " + ms + " ms (limit " + limit + " ms)" });
                else if (normLines(got) === normLines(c.output)) finish({ status: "pass", ms, got });
                else finish({ status: "wrong", ms, got, note: fileMode && !m.files["out.txt"] ? "out.txt was not created" : "" });
            }
        };
        w.onerror = (ev) => { ev.preventDefault(); finish({ status: "crash", msg: "Runner error: " + (ev.message || "unknown") }); };
        w.postMessage({ wasm, interactive: null, stdinText: fileMode ? "" : c.input, files: fileMode ? { "in.txt": c.input } : {} });
    });
}

async function runAllTests() {
    if (appMode !== "problems" || !currentProblem) return;
    if (phase === "loading" || phase === "compiling" || phase === "running" || (testRun && !testRun.finished) || testsActive) return;
    testsActive = true;
    syncRunButtons();
    try { await runAllTestsNow(); } finally { testsActive = false; syncRunButtons(); }
}
async function runAllTestsNow() {
    const p = currentProblem;
    const code = el.codeTextarea.value;
    const file = activeFile;
    switchPanel("tests");
    testResults = p.tests.cases.map(() => ({ status: "idle" }));
    if (session && !session.finished) { try { session.worker.terminate(); } catch (_) {} }
    session = null;
    cachedBuild = null;
    el.execMetaBar.classList.add("hidden");
    el.statusBar.classList.remove("error-state");
    clearNotice("run-stuck"); clearNotice("compile-slow");
    renderTests("Preparing...");

    if (toolchain.state !== "ready") {
        el.outputConsole.innerHTML = `<span style="color:var(--accent-sky);">Loading the C++ compiler (Clang/LLVM for WebAssembly)...</span>`;
        renderTests("Loading the compiler...");
        const ok = await ensureToolchain(() => runAllTests());
        if (ok === null) { renderTests("Waiting for your OK to download the compiler"); return; }
        if (!ok) { if (phase === "loading") setPhase("idle"); renderTests("Compiler could not be loaded"); return; }
        if (code !== el.codeTextarea.value || file !== activeFile) { setPhase("idle"); renderTests(); showToast("The code changed while the compiler was loading. Run the tests again.", "info"); return; }
    }
    setPhase("compiling");
    updateProgressUI({ step: 3, percent: 40, text: `Stage 3/4: Compiling and linking ${file}...` });
    renderTests("Compiling...");
    const t0 = performance.now();
    const res = await compileRequest("build", file, code, { maxMemoryMb: p.limits.memory_mb });
    const compileMs = Math.round(performance.now() - t0);
    clearNotice("compile-slow");
    if (res.cancelled) { if (phase === "compiling") setPhase("idle"); renderTests(); return; }
    const diags = !res.internal ? parseClangDiagnostics(res.stderr, file, code) : [];
    if (!res.internal && file === activeFile && code === el.codeTextarea.value) setDiagnostics(diags, code);
    // it built: still stop if a standard name's header isn't included (iRunner would fail)
    const missing = res.ok ? await findMissingHeaders(file, code) : [];
    if (missing.length) {
        if (file === activeFile && code === el.codeTextarea.value) setDiagnostics(diags.concat(missing), code);
        showCompileFailure(missingHeaderText(file, missing), compileMs, "clang++ -std=" + cppStd());
        switchPanel("output");
        setPhase("idle");
        renderTests("Compilation failed");
        return;
    }
    if (!res.ok) {
        showCompileFailure(res.internal ? "Internal compiler failure: " + res.stderr : (res.stderr.trim() || "Compilation failed."), compileMs, "clang++ -std=" + cppStd());
        switchPanel("output");
        setPhase("idle");
        renderTests("Compilation failed");
        return;
    }
    lastCompiledWasm = res.wasm;
    el.downloadWasmBtn.disabled = false;
    cachedBuild = { code, file, wasm: res.wasm, compileMs, compileStderr: res.stderr };
    testRun = { finished: false, cancel: null };
    setPhase("running");
    updateProgressUI({ step: 4, percent: 90, text: "Stage 4/4: Running tests..." });
    const mine = testRun;
    for (let i = 0; i < p.tests.cases.length; i++) {
        if (mine.finished) return;
        testResults[i] = { status: "running" };
        renderTests();
        const r = await runOneTest(i, res.wasm);
        if (mine.finished) return;
        testResults[i] = r;
        renderTests();
    }
    mine.finished = true;
    setPhase("idle");
    const passed = testResults.filter((r) => r.status === "pass").length;
    const key = p.uid;
    if (passed === testResults.length) progress[key] = "solved";
    else if (progress[key] !== "solved") progress[key] = "attempted";
    saveProgress();
    updateProgressUI({ step: 4, percent: 100, text: `Tests: ${passed}/${testResults.length} passed (Compile: ${compileMs}ms)`, state: passed === testResults.length ? "done" : "error" });
    renderNav();
    renderTests();
}
