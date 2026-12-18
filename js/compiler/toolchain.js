"use strict";
// Loading the Clang toolchain worker and sending it requests.
// =================================================================
// 7. COMPILER TOOLCHAIN (real Clang/LLD in a Web Worker) & WATCHDOG
// =================================================================
const toolchain = {
    worker: null,
    state: "unloaded",   // unloaded | loading | ready | failed
    loaded: 0,
    loadStart: 0,
    lastProgressAt: 0,
    doneAt: 0,
    attempt: 0,
    fromCache: false,
    loadPromise: null,
    resolveLoad: null,
    lastError: null,
    gateAck: false,
    stallShown: false,
    initShown: false
};
const pendingReq = new Map();
let nextReqId = 1;

function makeWorker(srcId) {
    // the worker scripts live in js/workers/
    return new Worker({"compilerWorkerSrc": "js/workers/compiler-worker.js?v=ff3f720b", "runnerWorkerSrc": "js/workers/runner-worker.js?v=e1e3a878"}[srcId]);
}

function flagSet(on) {
    try { if (on) localStorage.setItem(LOAD_FLAG, String(Date.now())); else localStorage.removeItem(LOAD_FLAG); } catch (_) {}
}
function flagGet() {
    try { return localStorage.getItem(LOAD_FLAG); } catch (_) { return null; }
}

function setToolchainUI() {
    const s = toolchain.state;
    el.toolchainDot.classList.toggle("ready", s === "ready");
    el.toolchainDot.classList.toggle("pulse", s === "loading");
    el.toolchainDot.classList.toggle("failed", s === "failed");
    const ver = CLANG_VERSION.split("-")[0];
    el.toolchainLabel.textContent =
        s === "ready" ? `Clang ${ver} ready` :
        s === "loading" ? (toolchain.loaded >= CLANG_TOTAL_BYTES - 1024 ? "Starting compiler..." : "Downloading compiler...") :
        s === "failed" ? "Compiler failed to load" : "Compiler not loaded";
    el.sidebarEngineBadge.textContent = s === "ready" ? "Clang Wasm" : s === "loading" ? "Loading..." : s === "failed" ? "Failed" : "Not loaded";
    el.preloadBtn.disabled = s === "loading" || s === "ready" || phase === "compiling" || phase === "running";
    el.preloadBtn.textContent = s === "ready" ? "Loaded" : s === "failed" ? "Retry load" : "Load compiler";
    setCheckStatus();
    syncGearStatus();
}

function describeLoadError(msg) {
    if (/memory|allocation|RangeError|too large|Out of/i.test(msg)) {
        return "The device probably ran out of memory while starting the compiler (it is about 100 MB of WebAssembly). Close other tabs or apps and retry, or use a desktop browser. Phones and low-memory devices often cannot run it.";
    }
    if (/blocked|security|SecurityError|Content Security|refused|worker/i.test(msg)) {
        return "The browser or the page's security policy blocked the compiler worker or its download. Pages shown inside embedded previews or sandboxed viewers often forbid this. Open the file directly in a normal browser tab.";
    }
    return "The download from cdn.jsdelivr.net failed. Check your internet connection and retry. If this page is shown inside an app or preview that blocks outside network requests, open it directly in a normal browser tab.";
}

function finishLoad(ok) {
    const resolve = toolchain.resolveLoad;
    toolchain.resolveLoad = null;
    toolchain.loadPromise = null;
    flagSet(false);
    clearNotice("stall");
    clearNotice("init-slow");
    setToolchainUI();
    if (resolve) resolve(ok);
}

function rejectPending(reason) {
    pendingReq.forEach((req) => req.resolve({ cancelled: true, reason }));
    pendingReq.clear();
}

function killToolchainWorker() {
    if (toolchain.worker) { try { toolchain.worker.terminate(); } catch (_) {} }
    toolchain.worker = null;
    rejectPending("worker stopped");
    checkBusy = false;
    pchBuilding = false;
    clearTimeout(pchTimer);
    checkState = "off";
}

function failLoad(message) {
    killToolchainWorker();
    toolchain.state = "failed";
    toolchain.lastError = message;
    setIntro("failed");
    updateProgressUI({ step: 1, percent: 100, text: "Could not load the compiler", state: "error" });
    showNotice("load-failed", "error",
        `<strong>The compiler could not be loaded.</strong> ${escapeHtml(describeLoadError(message))}<br><span class="notice-detail">Technical detail: ${escapeHtml(message)}</span>`,
        [{ label: "Retry", fn: () => { clearNotice("load-failed"); preloadToolchain(); } }]);
    finishLoad(false);
    syncDiagnosticsUI();
}

function abortToolchain(reason) {
    const wasLoading = toolchain.state === "loading";
    killToolchainWorker();
    toolchain.state = "unloaded";
    toolchain.lastError = null;
    toolchain.loaded = 0;
    if (wasLoading) finishLoad(false);
    setToolchainUI();
    syncDiagnosticsUI();
}

function paintLoadProgress() {
    const elapsed = Math.max(0.1, (performance.now() - toolchain.loadStart) / 1000);
    const downloading = toolchain.loaded < CLANG_TOTAL_BYTES - 1024;
    if (downloading) {
        updateProgressUI({
            step: 1,
            percent: Math.min(97, (toolchain.loaded / CLANG_TOTAL_BYTES) * 100),
            text: toolchain.fromCache
                ? "Stage 1/4: Loading compiler from the browser cache..."
                : "Stage 1/4: Downloading Clang/LLVM WebAssembly compiler (~99 MB, first time only)...",
            loadedMB: toolchain.loaded / 1048576,
            totalMB: CLANG_TOTAL_BYTES / 1048576,
            speedMBps: toolchain.loaded / 1048576 / elapsed
        });
    } else {
        if (!toolchain.doneAt) toolchain.doneAt = performance.now();
        updateProgressUI({ step: 2, percent: 98, text: "Stage 2/4: Starting the compiler (compiling WebAssembly modules)..." });
    }
    setToolchainUI();
}

function onCompilerMessage(e) {
    const m = e.data;
    if (m.type === "progress") {
        if (toolchain.state !== "loading") return;
        toolchain.loaded = m.loaded;
        toolchain.fromCache = !!m.cached;
        toolchain.lastProgressAt = performance.now();
        if (toolchain.stallShown) { toolchain.stallShown = false; clearNotice("stall"); }
        paintLoadProgress();
    } else if (m.type === "loaded") {
        toolchain.state = "ready";
        toolchain.lastError = null;
        setIntro("ready");
        if (IS_MOBILE) mobileOkSet(true);
        clearNotice("load-failed");
        updateProgressUI({ step: 2, percent: 100, text: "Compiler loaded and ready", state: "done" });
        finishLoad(true);
        scheduleCheck(50);
    } else if (m.type === "loadError") {
        failLoad(m.message);
    } else if (m.type === "workerError") {
        showNotice("worker-error", "error", `<strong>Compiler worker error:</strong> ${escapeHtml(m.message)}`);
    } else if (m.type === "pchReady") {
        pchBuilding = false;
        setCheckStatus();
    } else if (m.type === "compiled") {
        const req = pendingReq.get(m.id);
        if (req) { pendingReq.delete(m.id); req.resolve(m); }
    }
}

// keep the welcome text in Output in step with the compiler (only while it is still showing)
function setIntro(state) {
    const intro = document.getElementById("outputIntro");
    if (!intro) return;
    if (state === "ready") intro.innerHTML = `<div style="color:var(--msg-green-1); font-weight:700; font-size:14px; margin-bottom:10px;">&#10003; Compiler ready</div><div style="color:var(--msg-gray-3); line-height:1.7;">Press <strong style="color:var(--accent-green-hover);">Run</strong> (Ctrl+Enter) to compile and run your code right here in your browser.<span class="oc-gap"></span>Errors are underlined as you type.</div>`;
    else if (state === "loading") { const h = document.getElementById("introHead"); if (h) h.textContent = "Loading compiler…"; }
    else if (state === "failed") { const h = document.getElementById("introHead"); if (h) h.textContent = "Compiler failed to load"; }
}

function startToolchainLoad() {
    setIntro("loading");
    toolchain.loadPromise = new Promise((resolve) => {
        toolchain.resolveLoad = resolve;
        toolchain.state = "loading";
        toolchain.loaded = 0;
        toolchain.doneAt = 0;
        toolchain.fromCache = false;
        toolchain.stallShown = false;
        toolchain.initShown = false;
        toolchain.loadStart = toolchain.lastProgressAt = performance.now();
        clearNotice("load-failed");
        setPhase("loading");
        let w;
        try {
            w = makeWorker("compilerWorkerSrc");
        } catch (err) {
            failLoad("Web Worker could not be created: " + ((err && err.message) || err));
            return;
        }
        toolchain.worker = w;
        w.onmessage = onCompilerMessage;
        w.onerror = (ev) => {
            ev.preventDefault();
            failLoad("Compiler worker crashed or was blocked: " + (ev.message || "no details from the browser"));
        };
        w.onmessageerror = () => failLoad("Compiler worker sent an unreadable message");
        flagSet(true);
        paintLoadProgress();
        w.postMessage({ type: "load", base: CLANG_BASE, version: CLANG_VERSION, attempt: ++toolchain.attempt });
    });
    return toolchain.loadPromise;
}

// Resolves true when ready, false on failure/cancel, null when waiting for the user's OK (mobile data warning)
function ensureToolchain(resume) {
    if (toolchain.state === "ready") return Promise.resolve(true);
    if (toolchain.state === "loading") return toolchain.loadPromise;
    if (IS_MOBILE && !toolchain.gateAck && !mobileOk()) {
        showNotice("mobile-gate", "warn",
            "<strong>Download:</strong> ~99 MB (Wi-Fi recommended)<br><strong>Memory while compiling:</strong> ~0.5 GB",
            [{ label: "Download & continue", fn: () => { toolchain.gateAck = true; clearNotice("mobile-gate"); if (resume) resume(); } }]);
        return Promise.resolve(null);
    }
    return startToolchainLoad();
}

async function preloadToolchain() {
    if (phase !== "idle" && phase !== "waiting") return;
    const ok = await ensureToolchain(preloadToolchain);
    if (ok === null) return;
    if (phase === "loading") setPhase("idle");
    if (ok) showToast("Compiler loaded. Errors are now checked as you type.", "success");
}

// other Studio files go along so #include "helper.cpp" works (Problems mode compiles one file)
function extraFiles(file) {
    if (document.body.classList.contains("mode-problems")) return {};
    const x = {};
    Object.keys(projectBuffers).forEach((n) => { if (n !== file) x[n] = projectBuffers[n]; });
    return x;
}
function compileRequest(mode, file, code, opts) {
    return new Promise((resolve) => {
        if (!toolchain.worker || toolchain.state !== "ready") { resolve({ cancelled: true, reason: "not loaded" }); return; }
        const id = nextReqId++;
        pendingReq.set(id, { resolve, mode, file, startedAt: performance.now(), slowShown: false });
        toolchain.worker.postMessage(Object.assign({ type: "compile", id, mode, file, code, std: cppStd(), opt: buildOptFlag(), usePch: !IS_MOBILE, extra: extraFiles(file) }, opts || {}));
    });
}
