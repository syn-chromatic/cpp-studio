"use strict";
// Keyboard shortcuts (Settings -> Keyboard shortcuts, on by default):
//   Shift+Alt+F format, Alt+S comment lines, Alt+D uncomment lines, Ctrl+S save.
// Keys are matched by their position (e.code), so they work with any keyboard layout.
// Ctrl+Enter, Ctrl+/ and Ctrl+Space live in events.js and always work.

function saveNow() {
    if (inProblems()) saveProblemCode();
    else { projectBuffers[activeFile] = el.codeTextarea.value; saveStudio(); }
    showToast("Saved", "success");
}

function initShortcuts() {
    document.addEventListener("keydown", (e) => {
        if (!settings.shortcuts) return;
        const inEditor = e.target === el.codeTextarea;
        const typingElsewhere = !inEditor && e.target.closest && e.target.closest("input, textarea, select, [contenteditable]");
        const ctrl = e.ctrlKey || e.metaKey;
        // Ctrl+S anywhere on the page: save instead of the browser's "Save page as"
        if (ctrl && !e.altKey && !e.shiftKey && e.code === "KeyS") { e.preventDefault(); saveNow(); return; }
        if (typingElsewhere || !e.altKey || ctrl) return;
        if (e.shiftKey && e.code === "KeyF") { e.preventDefault(); formatCode(); return; }
        if (!e.shiftKey && e.code === "KeyS") { e.preventDefault(); if (inEditor) commentLines("add"); return; }
        if (!e.shiftKey && e.code === "KeyD") { e.preventDefault(); if (inEditor) commentLines("remove"); return; }
    }, true); // capture: before the editor's own key handling
}

// ---- the shortcut map ----
const SHORTCUT_GROUPS = [
    ["Editing", [["Format code", ["Shift", "Alt", "F"]], ["Comment lines", ["Alt", "S"]], ["Uncomment lines", ["Alt", "D"]],
        ["Toggle comment", ["Ctrl", "/"]], ["Suggestions", ["Ctrl", "Space"]]]],
    ["Files and running", [["Save", ["Ctrl", "S"]], ["Run", ["Ctrl", "Enter"]]]]
];
function openShortcutMap() {
    let box = document.getElementById("shortcutMap");
    if (!box) {
        box = document.createElement("div");
        box.id = "shortcutMap";
        box.className = "sm-shade hidden";
        box.innerHTML = `<div class="sm-box" role="dialog" aria-modal="true" aria-labelledby="smTitle">`
            + `<div class="sm-head">${ICONS.keyboard}<span id="smTitle">Keyboard shortcuts</span><span class="sm-fill"></span>`
            + `<button type="button" class="sm-close" aria-label="Close">${ICONS.close}</button></div><div class="sm-body">`
            + SHORTCUT_GROUPS.map(([g, rows]) => `<div class="sm-group">${escapeHtml(g)}</div>` + rows.map(([what, keys]) =>
                `<div class="sm-row"><span>${escapeHtml(what)}</span><span class="sm-keys">${keys.map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join('<span class="sm-plus">+</span>')}</span></div>`).join("")).join("")
            + `</div><div class="sm-off hidden">Keyboard shortcuts are off in Settings, so Shift+Alt+F, Alt+S, Alt+D and Ctrl+S do what the browser normally does.</div></div>`;
        document.body.appendChild(box);
        const close = () => box.classList.add("hidden");
        box.addEventListener("click", (e) => { if (e.target === box || e.target.closest(".sm-close")) close(); });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !box.classList.contains("hidden")) close(); });
    }
    box.querySelector(".sm-off").classList.toggle("hidden", !!settings.shortcuts);
    box.classList.remove("hidden");
    box.querySelector(".sm-close").focus();
}
