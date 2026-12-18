"use strict";
// Running the program in a worker, with terminal-style input.
// =================================================================
// 8. RUNNING THE PROGRAM (Web Worker + terminal-style input)
// =================================================================
let renderQueued = false;

// The console normally only grows: append the new output to one text node instead of rebuilding
// (and re-escaping) everything each frame. Anything else changed -> rebuild it all, as before.
let renderedOut = { session: null, head: "", note: "", node: null, len: 0 };
function renderRunOutput() {
    renderQueued = false;
    if (!session) return;
    const nearBottom = el.outputConsole.scrollHeight - el.outputConsole.scrollTop - el.outputConsole.clientHeight < 40;
    let head = "";
    if (session.usesStdin) {
        const lbl = (document.getElementById("stdinTabLabel") || {}).textContent || "Stdin";
        head += `<div style="color:var(--msg-gray-2); background:var(--msg-orange-1); padding:5px 10px; border-radius:5px; margin-bottom:10px; font-size:12px; font-weight:600; font-family:sans-serif;">Using ${escapeHtml(lbl)} (${session.stdinLines} line${session.stdinLines === 1 ? "" : "s"}) &middot; <a href="#" data-goto-stdin style="color:var(--msg-gray-2); text-decoration:underline;">Open it</a></div>`;
    }
    const warn = ((session.build.compileStderr || "").trim() + (session.stderr.trim() ? "\n" + session.stderr.trim() : "")).trim();
    if (warn) {
        head += `<div style="color:var(--msg-amber-1); background:var(--msg-orange-2); border:1px solid var(--msg-orange-3); padding:8px; border-radius:5px; margin-bottom:10px; font-size:12px;">${escapeHtml(warn)}</div>`;
    }
    const note = session.note || "";
    const waiting = session.finished === false && phase === "waiting";
    const r = renderedOut;
    if (!waiting && r.session === session && !el.outputConsole.querySelector(".term-input-row") && r.head === head && r.note === note && r.node && r.node.parentNode === el.outputConsole && session.stdout.length >= r.len) {
        if (session.stdout.length > r.len) r.node.appendData(session.stdout.slice(r.len));
    } else {
        el.outputConsole.innerHTML = head;
        const node = document.createTextNode(session.stdout);
        el.outputConsole.appendChild(node);
        if (note) {
            el.outputConsole.appendChild(document.createTextNode("\n"));
            const sp = document.createElement("span");
            sp.style.color = "var(--msg-amber-1)";
            sp.textContent = note;
            el.outputConsole.appendChild(sp);
        }
        Object.assign(r, { session, head, note, node });
        if (waiting) attachTerminalInput();
    }
    r.len = session.stdout.length;
    if (nearBottom) el.outputConsole.scrollTop = el.outputConsole.scrollHeight;
}

function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(renderRunOutput);
}

function attachTerminalInput() {
    const row = document.createElement("span");
    row.className = "term-input-row";
    const caret = document.createElement("span");
    caret.className = "term-caret";
    caret.textContent = "›";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "term-input";
    input.placeholder = IS_TOUCH ? "type input, tap Send" : "type input, Enter to send (Ctrl+D = EOF)";
    input.autocomplete = "off";
    input.autocapitalize = "off";
    input.spellcheck = false;
    row.appendChild(caret);
    row.appendChild(input);
    if (IS_TOUCH) {
        const send = document.createElement("button");
        send.type = "button";
        send.className = "btn btn-xs";
        send.textContent = "Send";
        send.addEventListener("click", () => submitInteractiveInput(input.value, false));
        const eof = document.createElement("button");
        eof.type = "button";
        eof.className = "btn btn-xs";
        eof.textContent = "End input";
        eof.addEventListener("click", () => submitInteractiveInput("", true));
        row.appendChild(document.createTextNode(" "));
        row.appendChild(send);
        row.appendChild(document.createTextNode(" "));
        row.appendChild(eof);
    }
    el.outputConsole.appendChild(row);
    el.outputConsole.scrollTop = el.outputConsole.scrollHeight;
    input.focus();
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            submitInteractiveInput(input.value, false);
        } else if (e.ctrlKey && (e.key === "d" || e.key === "D")) {
            e.preventDefault();
            submitInteractiveInput("", true);
        }
    });
}

function submitInteractiveInput(text, isEof) {
    if (phase !== "waiting" || !cachedBuild || !interactiveSession) return;
    if (cachedBuild.code !== el.codeTextarea.value || cachedBuild.file !== activeFile) {
        showToast("The code changed since it was built. Press Run to restart.", "error");
        return;
    }
    if (isEof) interactiveSession.eof = true;
    else interactiveSession.lines.push(text);
    startRun(cachedBuild, el.stdinInput.value);
}

function setRunMeta(statusHtml, exitText, runMs) {
    el.execMetaBar.classList.remove("hidden");
    el.execStatusBadge.innerHTML = statusHtml;
    el.execBackendBadge.textContent = "Clang/LLVM Wasm (wasm32-wasip1)";
    el.execWasmSizeBadge.classList.remove("hidden");
    el.execWasmSizeBadge.textContent = `main.wasm (${formatBytes(cachedBuild.wasm.byteLength)})`;
    el.execCompileTime.textContent = `Compile: ${cachedBuild.compileMs}ms`;
    el.execRunTime.textContent = `Run: ${runMs}ms`;
    el.execExitCode.textContent = exitText;
}

// Ends the running program early (user stop / output limit). Keeps the output produced so far.
function endRun(note, userStopped) {
    if (!session || session.finished) return;
    session.finished = true;
    try { session.worker.terminate(); } catch (_) {}
    session.note = `[${note}]`;
    clearNotice("run-stuck");
    const runMs = Math.round(performance.now() - session.startedAt);
    setPhase("idle");
    updateProgressUI({ step: 4, percent: 100, text: note, state: userStopped ? "done" : "error" });
    setRunMeta(`<span style="color:var(--msg-amber-1);">&#9632; ${escapeHtml(note)}</span>`, "Exit: -", runMs);
    renderRunOutput();
}

function finishRun(m) {
    if (!session || session.finished) return;
    if (m.files && appMode === "problems" && currentProblem && currentProblem.io.type === "file" && !m.needInput) {
        const o = m.files["out.txt"];
        session.stdout += (session.stdout && !session.stdout.endsWith("\n") ? "\n" : "") + "[out.txt]\n" + (o === undefined ? "(out.txt was not created)" : o);
    }
    session.finished = true;
    try { session.worker.terminate(); } catch (_) {}
    clearNotice("run-stuck");
    const runMs = Math.max(1, Math.round(performance.now() - session.startedAt));
    let statusHtml;
    let exitText;
    if (m.needInput) {
        session.finished = false; // still alive from the user's point of view
        setPhase("waiting");
        updateProgressUI({ step: 4, percent: 95, text: "Waiting for input - type in the Output console" });
        setRunMeta(`<span style="color:var(--msg-amber-1);">&#9000; Waiting for input</span>`, "Exit: -", runMs);
        renderRunOutput();
        el.statusIndicator.textContent = "⌨ Waiting for input...";
        return;
    }
    if (m.trap) {
        session.note = "Program crashed: " + m.trap + " (for example abort(), an out-of-bounds access, or running out of memory)";
        statusHtml = `<span style="color:var(--danger);">&#10005; Program crashed</span>`;
        exitText = "Exit: crash";
    } else {
        statusHtml = m.exitCode === 0
            ? `<span style="color:var(--accent-green-hover);">&#10003; Executed On-Device</span>`
            : `<span style="color:var(--msg-amber-1);">&#10003; Exited with code ${m.exitCode}</span>`;
        exitText = `Exit: ${m.exitCode}`;
        if (!session.stdout && !session.stderr.trim()) session.stdout = "(Program exited with no output)";
    }
    setPhase("idle");
    updateProgressUI({ step: 4, percent: 100, text: `Build & Run Complete (Compile: ${cachedBuild.compileMs}ms • Run: ${runMs}ms)`, state: "done" });
    setRunMeta(statusHtml, exitText, runMs);
    renderRunOutput();
}

function startRun(build, stdinStr) {
    const fileMode = appMode === "problems" && currentProblem && currentProblem.io.type === "file";
    const useInteractive = !fileMode && stdinStr.trim().length === 0;
    const interactive = useInteractive ? { lines: interactiveSession.lines.slice(), eof: interactiveSession.eof } : null;
    let w;
    try {
        w = makeWorker("runnerWorkerSrc");
    } catch (err) {
        setPhase("idle");
        el.outputConsole.innerHTML = `<div style="color:var(--danger);">Could not start the program runner (Web Worker blocked): ${escapeHtml((err && err.message) || String(err))}</div>`;
        return;
    }
    const now = performance.now();
    session = { usesStdin: stdinStr.trim().length > 0, stdinLines: stdinStr.replace(/\n+$/, "").split("\n").length, worker: w, startedAt: now, lastOutputAt: now, stdout: "", stderr: "", build, finished: false, stuckShown: false, note: "" };
    const mySession = session;
    setPhase("running");
    updateProgressUI({ step: 4, percent: 90, text: "Stage 4/4: Running..." });
    w.onmessage = (e) => {
        if (session !== mySession || mySession.finished) return;
        const m = e.data;
        if (m.type === "out") {
            mySession.lastOutputAt = performance.now();
            if (m.stream === "stdout") mySession.stdout += m.text; else mySession.stderr += m.text;
            if (mySession.stdout.length + mySession.stderr.length > OUTPUT_LIMIT_CHARS) {
                endRun("Output limit reached (2 million characters) - program stopped", false);
                return;
            }
            queueRender();
        } else if (m.type === "done") {
            finishRun(m);
        }
    };
    w.onerror = (ev) => {
        ev.preventDefault();
        if (session !== mySession || mySession.finished) return;
        finishRun({ trap: "runner error: " + (ev.message || "unknown") });
    };
    w.postMessage({ wasm: build.wasm, interactive, stdinText: fileMode ? "" : stdinStr, files: fileMode ? { "in.txt": stdinStr } : {} });
}
