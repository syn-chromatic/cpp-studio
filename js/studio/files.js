"use strict";
// Studio file explorer: create, rename, duplicate, download, delete, switch.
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
