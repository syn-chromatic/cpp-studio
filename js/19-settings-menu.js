"use strict";

// ---- settings dropdown (gear next to Backup) ----
const SETTING_ROWS = [
    { k: "fontSize", label: "Font size", opts: [["s", "S"], ["m", "M"], ["l", "L"]], help: "Size of the code in the editor." },
    { k: "tabSize", label: "Tab size", opts: [[2, "2"], [4, "4"]], help: "How many spaces one indent level uses. Tab, Enter and Backspace all follow it." },
    { k: "autoClose", label: "Auto-close brackets", help: "Typing ( [ { or a quote adds the closing one. Typing the closing one yourself just steps over it, and Enter between { } opens an indented line." },
    { k: "smartBackspace", label: "Smart backspace", help: "In the spaces at the start of a line, Backspace removes a whole indent level instead of one space. Anywhere else it deletes one character as usual." },
    { k: "suggestions", label: "Suggestions", help: "Shows matching functions, variables and snippets while you type. Ctrl+Space still opens the list when this is off." },
    { k: "liveErrors", label: "Check errors as I type", help: "Underlines mistakes a moment after you stop typing. When off, errors only show when you press Run." },
    { k: "bracketColors", label: "Bracket colours", help: "Colours matching ( ) [ ] { } by how deeply they are nested, so you can see which ones belong together." },
    { k: "autoload", label: "Load compiler on start", help: "Starts loading the compiler as soon as the page opens, so Run is ready sooner. When off, it loads the first time you press Run. On phones it only loads by itself after the first successful load." }
];
function applySettings() {
    document.body.classList.toggle("fs-s", settings.fontSize === "s");
    document.body.classList.toggle("fs-l", settings.fontSize === "l");
    document.body.classList.toggle("no-brcolors", !settings.bracketColors);
    if (!settings.liveErrors) { clearTimeout(checkTimer); diagnostics = []; checkState = "off"; syncDiagnosticsUI(); }
    renderEditor();
}
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {} }
function initSettings() {
    const btn = document.getElementById("settingsBtn");
    if (!btn) return;
    const menu = document.createElement("div");
    menu.className = "st-menu hidden";
    menu.setAttribute("role", "dialog"); menu.setAttribute("aria-label", "Settings");
    document.body.appendChild(menu);
    const draw = () => {
        menu.innerHTML = `<div class="st-title">Settings</div>` + SETTING_ROWS.map((r) => {
            const ctl = r.opts
                ? `<span class="st-seg">${r.opts.map(([v, t]) => `<button type="button" data-k="${r.k}" data-v="${v}" class="${String(settings[r.k]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</span>`
                : `<button type="button" class="st-tg${settings[r.k] ? " on" : ""}" data-k="${r.k}" role="switch" aria-checked="${!!settings[r.k]}" aria-label="${escapeHtml(r.label)}"></button>`;
            return `<div class="st-row"><span class="st-name">${escapeHtml(r.label)}</span><span class="st-fill"></span>${ctl}<button type="button" class="st-q" data-help="${r.k}" aria-label="What does ${escapeHtml(r.label)} do?">?</button></div><div class="st-help hidden" data-for="${r.k}">${escapeHtml(r.help)}</div>`;
        }).join("");
    };
    const place = () => {
        const r = btn.getBoundingClientRect();
        menu.style.top = (r.bottom + 6) + "px";
        menu.style.left = Math.max(6, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 6)) + "px";
    };
    const close = () => { menu.classList.add("hidden"); btn.classList.remove("open"); };
    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!menu.classList.contains("hidden")) { close(); return; }
        draw(); menu.classList.remove("hidden"); btn.classList.add("open"); place();
    });
    menu.addEventListener("click", (e) => {
        const q = e.target.closest("[data-help]");
        if (q) {
            const h = menu.querySelector(`.st-help[data-for="${q.dataset.help}"]`);
            const show = h.classList.contains("hidden");
            menu.querySelectorAll(".st-help").forEach((x) => x.classList.add("hidden"));
            menu.querySelectorAll(".st-q").forEach((x) => x.classList.remove("on"));
            if (show) { h.classList.remove("hidden"); q.classList.add("on"); }
            return;
        }
        const c = e.target.closest("[data-k]");
        if (!c) return;
        const k = c.dataset.k;
        if (c.dataset.v !== undefined) settings[k] = k === "tabSize" ? Number(c.dataset.v) : c.dataset.v;
        else settings[k] = !settings[k];
        saveSettings();
        const openHelp = menu.querySelector(".st-help:not(.hidden)");
        const keep = openHelp ? openHelp.dataset.for : null;
        draw();
        if (keep) { menu.querySelector(`.st-help[data-for="${keep}"]`).classList.remove("hidden"); menu.querySelector(`[data-help="${keep}"]`).classList.add("on"); }
        applySettings();
        if (k === "liveErrors" && settings.liveErrors) scheduleCheck(100);
    });
    document.addEventListener("pointerdown", (e) => { if (!menu.classList.contains("hidden") && !menu.contains(e.target) && !btn.contains(e.target)) close(); }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.classList.contains("hidden")) close(); });
    window.addEventListener("resize", () => { if (!menu.classList.contains("hidden")) place(); });
}

const FILE_RX = /^[A-Za-z0-9_.\-]{1,40}$/;
const BURGER = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
function renderExplorer() {
    const body = document.querySelector(".explorer-body");
    if (!body) return;
    body.innerHTML = Object.keys(projectBuffers).map((n) => {
        const e = escapeHtml(n);
        return `<div class="fx-row file-item${n === activeFile ? " active" : ""}" data-file="${e}"><span class="file-badge">C++</span><span class="file-name">${e}</span><button class="fx-burg" type="button" data-menu="${e}" title="Options for ${e}" aria-label="Options for ${e}">${BURGER}</button></div>`;
    }).join("");
}
function cleanName(raw) {
    let name = String(raw).trim();
    if (!/\.cpp$/i.test(name)) name += ".cpp";
    if (!FILE_RX.test(name)) { showToast("File names can only use letters, digits, _ . -", "error"); return null; }
    return name;
}
// rebuild the buffer object so file order is kept (used by rename and duplicate)
function setBuffers(entries) {
    Object.keys(projectBuffers).forEach((k) => delete projectBuffers[k]);
    entries.forEach(([k, v]) => { projectBuffers[k] = v; });
}

function createFile(raw) {
    const name = cleanName(raw);
    if (!name) return;
    if (Object.prototype.hasOwnProperty.call(projectBuffers, name)) { showToast(`${name} already exists`, "error"); switchFile(name); return; }
    projectBuffers[activeFile] = el.codeTextarea.value;
    projectBuffers[name] = HELLO;
    renderExplorer();
    switchFile(name);
    saveStudio();
    showToast(`Created ${name}`, "success");
}

// inline name editor: in a row (rename) or as a new row at the end (new file)
function nameEditor(row, initial, onDone) {
    const inp = document.createElement("input");
    inp.className = "fx-input"; inp.value = initial; inp.maxLength = 40; inp.spellcheck = false; inp.placeholder = "name.cpp";
    inp.setAttribute("autocapitalize", "off"); inp.setAttribute("autocorrect", "off");
    row.appendChild(inp);
    inp.focus();
    const dot = initial.lastIndexOf(".");
    inp.setSelectionRange(0, dot > 0 ? dot : initial.length);
    let done = false;
    const finish = (ok) => { if (done) return; done = true; const v = inp.value; onDone(ok ? v : null); };
    inp.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); finish(true); }
        else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    inp.addEventListener("blur", () => finish(true));
    inp.addEventListener("click", (e) => e.stopPropagation());
}
function startNewFile() {
    const body = document.querySelector(".explorer-body");
    if (body.querySelector(".fx-input")) return;
    const row = document.createElement("div");
    row.className = "fx-row";
    row.innerHTML = '<span class="file-badge">C++</span>';
    body.appendChild(row);
    nameEditor(row, "", (v) => { row.remove(); if (v && v.trim()) createFile(v); });
}
function renameFile(name) {
    const row = document.querySelector(`.explorer-body .fx-row[data-file="${CSS.escape(name)}"]`);
    if (!row) return;
    row.querySelector(".file-name").style.display = "none";
    row.querySelector(".fx-burg").style.display = "none";
    nameEditor(row, name, (v) => {
        const next = v === null ? null : cleanName(v);
        if (!next || next === name) { renderExplorer(); return; }
        if (Object.prototype.hasOwnProperty.call(projectBuffers, next)) { showToast(`${next} already exists`, "error"); renderExplorer(); return; }
        if (name === activeFile) projectBuffers[activeFile] = el.codeTextarea.value;
        setBuffers(Object.entries(projectBuffers).map(([k, c]) => [k === name ? next : k, c]));
        if (codeHist) codeHist.rekey(name, next);
        if (activeFile === name) { activeFile = next; el.activeTabTitle.textContent = next; }
        renderExplorer();
        saveStudio();
        showToast(`Renamed to ${next}`, "success");
    });
}
function duplicateFile(name) {
    if (name === activeFile) projectBuffers[activeFile] = el.codeTextarea.value;
    const base = name.replace(/\.cpp$/i, "");
    let copy = base + "_copy.cpp", k = 2;
    while (Object.prototype.hasOwnProperty.call(projectBuffers, copy)) copy = base + "_copy" + (k++) + ".cpp";
    const out = [];
    Object.entries(projectBuffers).forEach(([n, c]) => { out.push([n, c]); if (n === name) out.push([copy, c]); });
    setBuffers(out);
    renderExplorer();
    saveStudio();
    showToast(`Created ${copy}`, "success");
}
function downloadFile(name) {
    const code = name === activeFile ? el.codeTextarea.value : projectBuffers[name];
    const url = URL.createObjectURL(new Blob([code], { type: "text/x-c++src" }));
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function deleteFile(name, anchor) {
    const names = Object.keys(projectBuffers);
    if (names.length <= 1) { showToast("You can't delete the last file", "error"); return; }
    const go = () => {
        delete projectBuffers[name];
        if (codeHist) codeHist.drop(name);
        if (name === activeFile) switchFile(Object.keys(projectBuffers)[0], true);
        renderExplorer();
        saveStudio();
        showToast(`Deleted ${name}`, "info");
    };
    confirmPop(anchor || document.querySelector(".explorer-body"), `Delete <b>${escapeHtml(name)}</b>?<br><span style="color:var(--text-dim);font-size:12px;">This can't be undone.</span>`, "Delete", go, true);
}
function closeFileMenu() {
    document.querySelectorAll(".file-menu").forEach((m) => m.remove());
    document.querySelectorAll(".fx-burg.open").forEach((b) => b.classList.remove("open"));
}
function openFileMenu(btn, name) {
    const wasOpen = btn.classList.contains("open");
    closeFileMenu();
    if (wasOpen) return;
    btn.classList.add("open");
    const last = Object.keys(projectBuffers).length <= 1;
    const m = document.createElement("div");
    m.className = "file-menu";
    m.innerHTML = `<button data-act="rename"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>Rename</button><button data-act="duplicate"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>Duplicate</button><button data-act="download"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>Download</button><div class="sep"></div><button data-act="delete" class="danger"${last ? ' disabled title="You can\'t delete the last file"' : ""}><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>Delete</button>`;
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect();
    const top = r.bottom + 4 + m.offsetHeight > window.innerHeight ? r.top - m.offsetHeight - 4 : r.bottom + 4;
    m.style.top = top + "px";
    m.style.left = Math.max(6, Math.min(r.right - m.offsetWidth, window.innerWidth - m.offsetWidth - 6)) + "px";
    m.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-act]");
        if (!b || b.disabled) return;
        const act = b.dataset.act;
        closeFileMenu();
        if (act === "rename") renameFile(name);
        else if (act === "duplicate") duplicateFile(name);
        else if (act === "download") downloadFile(name);
        else if (act === "delete") deleteFile(name, btn);
    });
    const away = (e) => { if (!m.contains(e.target) && e.target !== btn && !btn.contains(e.target)) { closeFileMenu(); document.removeEventListener("pointerdown", away, true); } };
    setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
}

function switchFile(fileName, skipSave) {
    if (!Object.prototype.hasOwnProperty.call(projectBuffers, fileName)) return;
    if (!skipSave) projectBuffers[activeFile] = el.codeTextarea.value;
    activeFile = fileName;
    diagnostics = [];
    checkState = "off";

    el.activeTabTitle.textContent = fileName;
    el.modifiedDot.classList.add("hidden");
    document.querySelectorAll(".file-item").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.file === fileName);
    });

    el.codeTextarea.value = projectBuffers[fileName];
    if (codeHist) codeHist.use(fileName);
    saveStudio();
    syncDiagnosticsUI();
    updateCursorStatus();
    scheduleCheck(100);
}

function initEvents() {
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

    el.codeScroller.addEventListener("scroll", () => {
        el.gutter.scrollTop = el.codeScroller.scrollTop;
        hideDiagTooltip();
    });

    // Hover (mouse) or tap (touch) on underlined code shows Clang's message
    el.codeTextarea.addEventListener("mousemove", (e) => {
        const hits = diagnosticsAtPoint(e.clientX, e.clientY, 0);
        if (!hits.length) { hideDiagTooltip(); return; }
        const key = hits.map((d) => d.line + ":" + d.col + d.message).join("|");
        if (key === tipKey) return;
        hideDiagTooltip();
        tipKey = key;
        const x = e.clientX;
        const y = e.clientY;
        tipTimer = setTimeout(() => showDiagTooltip(hits, x, y), 250);
    });
    el.codeTextarea.addEventListener("mouseleave", hideDiagTooltip);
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
        if (hits.length) { e.preventDefault(); tipKey = "touch"; showDiagTooltip(hits, t.clientX, t.clientY); }
        else hideDiagTooltip();
    }, { passive: false });

    el.codeTextarea.addEventListener("beforeinput", onBeforeInput);
    el.codeTextarea.addEventListener("input", () => {
        handleCodeInput();
        openAutocomplete(false);
    });
    initSettings();
    applySettings();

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
    el.runBtn.addEventListener("click", () => compileAndRun(false));
    el.stopBtn.addEventListener("click", stopCurrent);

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
    const stopDrag = () => { dragging = false; resizer.classList.remove("active"); };
    resizer.addEventListener("pointerup", stopDrag);
    resizer.addEventListener("pointercancel", stopDrag);

    // Anything unexpected must be visible, never silent
    window.addEventListener("error", (e) => {
        showNotice("js-error", "error", `<strong>Unexpected error:</strong> ${escapeHtml(e.message || "unknown")}`);
    });
    window.addEventListener("unhandledrejection", (e) => {
        const r = e.reason;
        showNotice("js-error", "error", `<strong>Unexpected error:</strong> ${escapeHtml((r && r.message) || String(r))}`);
    });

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
