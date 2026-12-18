"use strict";
// Wiring of the editor, toolbar, panels and environment checks (Studio and shared).

// editor text, undo history, the Build tab and the undo/redo buttons
function initEditorState() {
    el.codeTextarea.value = projectBuffers[activeFile];
    el.activeTabTitle.textContent = activeFile;
    renderExplorer();
    codeHist = makeHistory(el.codeTextarea, () => handleCodeInput());
    // compact Build tab: follow every change of the exec meta strip, remember Details open/closed
    new MutationObserver(() => syncBuild()).observe(el.execMetaBar, { subtree: true, childList: true, characterData: true, attributes: true });
    const bldOpen = (on) => { $("bldDetails").classList.toggle("hidden", !on); $("bldToggle").classList.toggle("open", on); try { localStorage.setItem("cppstudio.buildDetails", on ? "1" : "0"); } catch (_) {} };
    $("bldToggle").addEventListener("click", () => bldOpen($("bldDetails").classList.contains("hidden")));
    bldOpen((() => { try { return localStorage.getItem("cppstudio.buildDetails") === "1"; } catch (_) { return false; } })());
    syncBuild();
    codeHist.use(activeFile);
    stdinHist = makeHistory(el.stdinInput, () => el.stdinInput.dispatchEvent(new Event("input")));
    // undo/redo buttons: keep the editor focused (on phones the keyboard stays open)
    codeHist.onState = (u, r) => {
        $("undoBtn").classList.toggle("is-off", !u); $("undoBtn").setAttribute("aria-disabled", String(!u));
        $("redoBtn").classList.toggle("is-off", !r); $("redoBtn").setAttribute("aria-disabled", String(!r));
    };
    codeHist.notify();
    [["undoBtn", () => codeHist.undo()], ["redoBtn", () => codeHist.redo()]].forEach(([id, fn]) => {
        const b = $(id);
        b.addEventListener("pointerdown", (e) => e.preventDefault());
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", fn);
    });
    stdinHist.use("stdin");
    syncDiagnosticsUI();
    updateCursorStatus();
    setPhase("idle");
}

// scroll sync, and hovering or tapping underlined code to see Clang's message
function initDiagnosticHover() {
    el.codeScroller.addEventListener("scroll", () => {
        el.gutter.scrollTop = el.codeScroller.scrollTop;
        hideDiagTooltip();
    });

    // Hover (mouse) or tap (touch) on underlined code shows Clang's message
    el.codeTextarea.addEventListener("mousemove", (e) => {
        const hits = diagnosticsAtPoint(e.clientX, e.clientY, 0);
        clearTimeout(tipSwitchTimer);
        const fn = functionAtPoint(e.clientX, e.clientY);
        if (!hits.length && !fn) { hideDiagTooltipSoon(); return; }
        const key = hits.map((d) => d.line + ":" + d.col + d.message).join("|") + "#" + (fn ? fn.start : "");
        if (key === tipKey) { clearTimeout(tipHideTimer); return; }
        const x = e.clientX;
        const y = e.clientY;
        const swap = () => { hideDiagTooltip(); tipKey = key; showHover(hits, fn, x, y, key); };
        if (!el.diagTooltip.classList.contains("hidden")) {
            // a popup is open and the mouse crossed another error (often on the way into the popup):
            // switch only if the mouse stays on that error
            clearTimeout(tipHideTimer);
            tipSwitchTimer = setTimeout(() => { if (!el.diagTooltip.matches(":hover")) swap(); }, TIP_GRACE_MS);
            return;
        }
        hideDiagTooltip();
        tipKey = key;
        tipTimer = setTimeout(swap, 250);
    });
    el.codeTextarea.addEventListener("mouseleave", hideDiagTooltipSoon);
    el.diagTooltip.addEventListener("mouseenter", () => { clearTimeout(tipHideTimer); clearTimeout(tipSwitchTimer); });
    el.diagTooltip.addEventListener("mouseleave", hideDiagTooltipSoon);
    // Touch: tapping an underlined word shows only the message (the cursor stays where it is,
    // so iOS does not also pop up its copy/paste menu). Tapping anywhere else moves the cursor as usual.
    let touchStart = null;
    el.codeTextarea.addEventListener("touchstart", (e) => {
        const t = e.touches[0];
        touchStart = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
    }, { passive: true });
    el.codeTextarea.addEventListener("touchend", (e) => {
        if (!touchStart) return;
        const t = e.changedTouches[0];
        const tap = Math.hypot(t.clientX - touchStart.x, t.clientY - touchStart.y) <= 10 && Date.now() - touchStart.at <= 450;
        touchStart = null;
        if (!tap) return;
        const hits = diagnosticsAtPoint(t.clientX, t.clientY, 0);
        if (hits.length) { e.preventDefault(); tipKey = "touch"; showHover(hits, functionAtPoint(t.clientX, t.clientY), t.clientX, t.clientY, "touch"); }
        else hideDiagTooltip();
    }, { passive: false });
}

// typing in the editor
function initEditorInput() {
    el.codeTextarea.addEventListener("beforeinput", onBeforeInput);
    el.codeTextarea.addEventListener("input", () => {
        handleCodeInput();
        openAutocomplete(false);
    });
}

// clicks and keys in the editor: suggestions, Ctrl+Space, Tab, Ctrl+/, Alt+arrows, Enter
function initEditorKeys() {
    el.codeTextarea.addEventListener("click", () => {
        updateCursorStatus();
        el.intellisensePopup.classList.add("hidden");
    });

    el.codeTextarea.addEventListener("keyup", (e) => {
        if (!["ArrowUp", "ArrowDown", "Enter", "Tab", "Escape"].includes(e.key)) updateCursorStatus();
    });

    el.codeTextarea.addEventListener("keydown", (e) => {
        if (!el.intellisensePopup.classList.contains("hidden")) {
            const real = suggestItems.filter((x) => !x.inert).length;
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && real) {
                e.preventDefault();
                const n = real; // the loading row (if any) is always last
                suggestIdx = e.key === "ArrowDown" ? (suggestIdx + 1) % n : (suggestIdx - 1 + n) % n;
                renderAutocompleteList();
                return;
            }
            if ((e.key === "Enter" || e.key === "Tab") && real && !(suggestItems[suggestIdx] || {}).inert) {
                e.preventDefault();
                applyAutocomplete(suggestIdx);
                return;
            }
            if (e.key === "Enter" || e.key === "Tab") el.intellisensePopup.classList.add("hidden");
            if (e.key === "Escape") {
                e.preventDefault();
                el.intellisensePopup.classList.add("hidden");
                return;
            }
        }

        if ((e.ctrlKey || e.metaKey) && e.code === "Space") {
            e.preventDefault();
            openAutocomplete(true);
            return;
        }

        if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            const ta = el.codeTextarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
            if (e.shiftKey || v.slice(a, b).includes("\n")) { indentLines(e.shiftKey); return; }
            const unit = indentUnit().length, col = a - lineStartAt(v, a);
            const sp = " ".repeat(unit - (col % unit)); // to the next tab stop, like VS Code
            edit(a, b, sp, a + sp.length);
            return;
        }
        if ((e.ctrlKey || e.metaKey) && (e.key === "/" || e.code === "Slash")) { e.preventDefault(); toggleComment(); return; }
        if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault(); moveLines(e.key === "ArrowUp" ? -1 : 1, e.shiftKey); return;
        }

        if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            doEnter();
        }
    });
}

// Ctrl+Enter, the file list, and the Run/Compile/Format/Copy/Reset/... buttons
function initToolbar() {
    window.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            compileAndRun(false);
        }
    });

    document.querySelector(".explorer-body").addEventListener("click", (e) => {
        const menuBtn = e.target.closest("[data-menu]");
        if (menuBtn) { e.stopPropagation(); openFileMenu(menuBtn, menuBtn.dataset.menu); return; }
        if (e.target.closest(".fx-input")) return;
        const item = e.target.closest(".file-item");
        if (item) switchFile(item.dataset.file);
    });
    $("newFileBtn").addEventListener("click", startNewFile);

    el.preloadBtn.addEventListener("click", () => { switchPanel("build"); preloadToolchain(); });
    el.formatBtn.addEventListener("click", formatCode);
    el.compileBtn.addEventListener("click", () => compileAndRun(true));
    el.runBtn.addEventListener("click", () => { if (el.runBtn.classList.contains("is-stop")) stopCurrent(); else compileAndRun(false); });

    el.downloadWasmBtn.addEventListener("click", () => {
        if (!lastCompiledWasm) return;
        const blob = new Blob([lastCompiledWasm], { type: "application/wasm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = activeFile.replace(/\.cpp$/, "") + ".wasm";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        showToast("Downloaded compiled .wasm binary", "success");
    });

    el.copyBtn.addEventListener("click", async () => {
        const text = el.codeTextarea.value;
        try {
            await navigator.clipboard.writeText(text);
        } catch (_) {
            const tmp = document.createElement("textarea");
            tmp.value = text;
            tmp.style.position = "fixed";
            tmp.style.opacity = "0";
            document.body.appendChild(tmp);
            tmp.select();
            const ok = document.execCommand("copy");
            tmp.remove();
            if (!ok) { showToast("Copy failed - select the code and copy it manually", "error"); return; }
        }
        showToast("Copied code to clipboard", "success");
    });

    el.resetBtn.addEventListener("click", () => {
        if (document.body.classList.contains("mode-problems")) return; // Problems mode has its own reset
        confirmPop(el.resetBtn, `Reset <b>${escapeHtml(activeFile)}</b> to Hello World?`, "Reset", doStudioReset);
    });
    function doStudioReset() {
        el.codeTextarea.value = HELLO;
        projectBuffers[activeFile] = HELLO;
        if (codeHist) codeHist.check();
        el.modifiedDot.classList.add("hidden");
        diagnostics = [];
        checkState = "off";
        syncDiagnosticsUI();
        scheduleCheck(100);
        showToast(`Reset ${activeFile} (Ctrl+Z to undo)`, "info");
    }

    document.querySelectorAll(".panel-tab").forEach((btn) => {
        btn.addEventListener("click", () => switchPanel(btn.dataset.panel));
    });
    $("statusProblemsBtn").addEventListener("click", () => switchPanel("problems"));
}

// Output and Stdin tabs
function initOutputAndStdin() {
    $("clearOutputBtn").addEventListener("click", () => {
        el.execMetaBar.classList.add("hidden");
        if (phase === "waiting") setPhase("idle");
        el.outputConsole.innerHTML = `<span style="color:var(--text-muted);">Console cleared.</span>`;
    });

    const syncStdinBadge = () => el.stdinBadge.classList.toggle("hidden", el.stdinInput.value.trim().length === 0);
    el.stdinInput.addEventListener("input", syncStdinBadge);
    syncStdinBadge();
    el.outputConsole.addEventListener("click", (e) => {
        if (e.target.closest && e.target.closest("[data-goto-stdin]")) { e.preventDefault(); switchPanel("stdin"); }
    });
    $("clearStdinBtn").addEventListener("click", () => {
        el.stdinInput.value = "";
        el.stdinInput.dispatchEvent(new Event("input")); // badge, undo history and the input picker follow
    });
}

// the draggable divider between editor and output
function initSplitResizer() {
    // Resizable split pane (mouse, touch and pen)
    const resizer = $("splitResizer");
    const workspace = $("workspace");
    const editorPane = $("editorPane");
    let dragging = false;
    resizer.addEventListener("pointerdown", (e) => {
        dragging = true;
        resizer.classList.add("active");
        try { resizer.setPointerCapture(e.pointerId); } catch (_) {}
    });
    resizer.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const rect = workspace.getBoundingClientRect();
        if (window.innerWidth > 768) {
            // width measured from the editor's own left edge (the problem statement may sit left of it);
            // keep at least 180 px for the editor and 262 px for the output pane (tabs fit on two rows)
            const er = editorPane.getBoundingClientRect();
            const px = Math.min(rect.right - er.left - 262, Math.max(180, e.clientX - er.left));
            editorPane.style.width = (px / rect.width) * 100 + "%";
        } else {
            const pct = Math.min(76, Math.max(25, ((e.clientY - rect.top) / rect.height) * 100));
            editorPane.style.height = pct + "%";
        }
    });
    // the drag sets a width on desktop and a height on phones: each only belongs to its own layout,
    // so switching layout (resizing the window) puts the other one aside and brings this one back
    const narrow = window.matchMedia("(max-width: 768px)");
    let desktopWidth = "", phoneHeight = "";
    const onLayout = () => {
        if (narrow.matches) { desktopWidth = editorPane.style.width || desktopWidth; editorPane.style.width = ""; editorPane.style.height = phoneHeight; }
        else { phoneHeight = editorPane.style.height || phoneHeight; editorPane.style.height = ""; editorPane.style.width = desktopWidth; }
    };
    narrow.addEventListener("change", onLayout);
    const stopDrag = () => { dragging = false; resizer.classList.remove("active"); };
    resizer.addEventListener("pointerup", stopDrag);
    resizer.addEventListener("pointercancel", stopDrag);
}

// anything unexpected is shown, never silent
function initErrorReporting() {
    // Anything unexpected must be visible, never silent
    window.addEventListener("error", (e) => {
        showNotice("js-error", "error", `<strong>Unexpected error:</strong> ${escapeHtml(e.message || "unknown")}`);
    });
    window.addEventListener("unhandledrejection", (e) => {
        const r = e.reason;
        showNotice("js-error", "error", `<strong>Unexpected error:</strong> ${escapeHtml((r && r.message) || String(r))}`);
    });
}

// browser support, a crashed last load, starting the compiler download
function initEnvironmentChecks() {
    // Environment checks and first-visit notices
    if (typeof WebAssembly === "undefined" || typeof Worker === "undefined") {
        showNotice("unsupported", "error", "<strong>This browser cannot run the compiler</strong> (it needs WebAssembly and Web Workers). The editor works, but nothing can be compiled or run. Try an up-to-date Chrome, Edge, Firefox or Safari.");
        el.preloadBtn.disabled = true;
        el.runBtn.disabled = true;
        el.compileBtn.disabled = true;
    }
    if (flagGet()) {
        flagSet(false);
        mobileOkSet(false); // the last load did not finish: ask again before the next download
        showNotice("crashed", "warn", "<strong>The last attempt to load the compiler did not finish.</strong> The page was probably closed or reloaded, or the browser ran out of memory and closed the tab (common on phones). If it happens again, use a desktop browser.");
    }
    // Desktop: start loading the compiler right away (skipped after a crashed attempt, and on phones, which are asked first)
    if (settings.autoload && (!IS_MOBILE || mobileOk()) && !el.preloadBtn.disabled && !document.getElementById("notice-crashed")) {
        setTimeout(preloadToolchain, 300);
    }
    if (IS_MOBILE && !mobileOk()) {
        showNotice("mobile-gate", "warn",
            "<strong>Download:</strong> ~99 MB (Wi-Fi recommended)<br><strong>Memory while compiling:</strong> ~0.5 GB",
            [{ label: "Download", fn: () => { toolchain.gateAck = true; clearNotice("mobile-gate"); preloadToolchain(); } }]);
    }
}
