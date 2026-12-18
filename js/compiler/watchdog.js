"use strict";
// Notices when a download, compile or run looks stuck.
// ---- stuck detection ----
function tick() {
    const now = performance.now();

    if (toolchain.state === "loading") {
        const downloading = toolchain.loaded < CLANG_TOTAL_BYTES - 1024;
        if (downloading) {
            const quiet = (now - toolchain.lastProgressAt) / 1000;
            if (quiet > 20 && !toolchain.stallShown) {
                toolchain.stallShown = true;
                showNotice("stall", "error",
                    `<strong>The download looks stuck:</strong> no data for ${Math.round(quiet)} seconds. Check your connection.`,
                    [{ label: "Retry download", fn: () => { clearNotice("stall"); retryLoad(); } },
                     { label: "Cancel", fn: () => { clearNotice("stall"); stopCurrent(); } }]);
            }
        } else if (toolchain.doneAt) {
            const sec = Math.round((now - toolchain.doneAt) / 1000);
            el.hudStageText.textContent = `Stage 2/4: Starting the compiler... ${sec}s`;
            if (sec > 90 && !toolchain.initShown) {
                toolchain.initShown = true;
                showNotice("init-slow", "warn",
                    "<strong>Starting the compiler is taking unusually long.</strong> The device may be low on memory or very slow. You can keep waiting, or cancel and retry.",
                    [{ label: "Cancel", fn: () => { clearNotice("init-slow"); stopCurrent(); } }]);
            }
        }
    }

    pendingReq.forEach((req) => {
        if (req.mode !== "build") return;
        const sec = Math.round((now - req.startedAt) / 1000);
        if (phase === "compiling") el.hudStageText.textContent = `Stage 3/4: Compiling and linking ${req.file}... ${sec}s`;
        if (sec > 60 && !req.slowShown) {
            req.slowShown = true;
            showNotice("compile-slow", "warn",
                `<strong>Compilation has been running for ${sec} seconds.</strong> Big programs can be slow, but it may also be stuck (low memory). Stopping shuts the compiler down; it reloads on the next Run.`,
                [{ label: "Stop", fn: () => { clearNotice("compile-slow"); stopCurrent(); } }]);
        }
    });

    if (session && !session.finished && phase === "running") {
        const sec = Math.round((now - session.startedAt) / 1000);
        const quiet = (now - session.lastOutputAt) / 1000;
        el.hudStageText.textContent = `Stage 4/4: Running... ${sec}s`;
        if (quiet > 5 && !session.stuckShown) {
            session.stuckShown = true;
            showNotice("run-stuck", "warn",
                `<strong>The program has produced no output for ${Math.round(quiet)} seconds.</strong> It may be in an infinite loop or doing heavy work.`,
                [{ label: "Stop program", fn: () => { clearNotice("run-stuck"); stopCurrent(); } }]);
        }
    }
}
setInterval(tick, 1000);

function retryLoad() {
    abortToolchain("retry");
    preloadToolchain();
}

// Stop button: cancels whatever is currently happening
function stopCurrent() {
    if (typeof testRun !== "undefined" && testRun && !testRun.finished && phase === "running") { cancelTests(); return; }
    if (phase === "loading") {
        abortToolchain("cancelled");
        setPhase("idle");
        updateProgressUI({ step: 0, percent: 0, text: "Download cancelled. Press Load compiler to retry." });
        el.outputConsole.innerHTML = `<span style="color:var(--msg-amber-1);">Download cancelled.<span class="oc-gap"></span>Nothing was compiled or run.</span>`;
        showToast("Download cancelled", "info");
    } else if (phase === "compiling") {
        abortToolchain("stopped");
        clearNotice("compile-slow");
        setPhase("idle");
        updateProgressUI({ step: 0, percent: 0, text: "Compilation stopped" });
        el.outputConsole.innerHTML = `<span style="color:var(--msg-amber-1);">Compilation stopped.<span class="oc-gap"></span>The compiler was shut down and reloads on the next Run (from the browser cache if it was stored).</span>`;
        showToast("Compilation stopped", "info");
    } else if (phase === "running") {
        endRun("Stopped by user", true);
    }
}
