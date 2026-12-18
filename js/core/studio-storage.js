"use strict";
// Saving Studio files in this browser, safe with several tabs open.
// ---- Studio files in this browser's storage, safe with several tabs open ----
// Each tab remembers the version it last saved or loaded (studioSynced). A save writes only the
// files this tab changed since then; files it didn't touch take the stored (maybe newer) version.
let saveTimer = 0;
let studioSynced = Object.assign({}, window.__studioLoaded || {});
const inProblems = () => document.body.classList.contains("mode-problems");
let storageWarned = false;
function storageFailed() {
    if (storageWarned) return;
    storageWarned = true;
    showNotice("storage-full", "error", "<strong>Your work couldn't be saved in this browser.</strong> Its storage may be full or blocked (private window?). Open Backup and download a backup so nothing is lost.",
        [{ label: "Open Backup", fn: () => { clearNotice("storage-full"); document.getElementById("backupBtn").click(); } },
         { label: "Dismiss", fn: () => clearNotice("storage-full") }]);
}
function studioNow() { // this tab's Studio files, including the editor's unsaved text
    if (!inProblems()) projectBuffers[activeFile] = el.codeTextarea.value;
    else if (typeof studioState !== "undefined" && studioState) projectBuffers[studioState.file] = studioState.code;
    return projectBuffers;
}
function readStoredStudio() {
    try { const st = JSON.parse(localStorage.getItem(STUDIO_KEY) || "null"); return st && st.files && typeof st.files === "object" ? st : null; } catch (_) { return null; }
}
// Merge this tab's files with the stored ones; returns {files, changedHere}
function mergeStudio(stored) {
    const mine = studioNow(), base = studioSynced, theirs = stored ? stored.files : null, out = {};
    const curFile = inProblems() && studioState ? studioState.file : activeFile;
    let changedHere = false;
    Object.keys(mine).forEach((n) => {
        if (mine[n] !== base[n]) { out[n] = mine[n]; changedHere = true; }         // edited or created here
        else if (theirs && typeof theirs[n] === "string") out[n] = theirs[n];      // untouched here: take the stored version
        else if (!theirs || n === curFile) out[n] = mine[n];                       // nothing stored yet / keep the open file
        // else: deleted in another tab
    });
    Object.keys(base).forEach((n) => { if (!(n in mine)) changedHere = true; });   // deleted or renamed here
    if (theirs) Object.keys(theirs).forEach((n) => {
        if (!(n in out) && !(n in mine) && !(n in base) && typeof theirs[n] === "string") out[n] = theirs[n]; // created in another tab
    });
    return { files: out, changedHere };
}
// Put merged files into this tab (editor text too, when it wasn't edited here)
function applyStudio(files) {
    const cur = inProblems() && studioState ? studioState.file : activeFile;
    const names = Object.keys(files);
    const before = Object.keys(projectBuffers).join("\n");
    setBuffers(Object.entries(files));
    studioSynced = Object.assign({}, files);
    if (inProblems()) {
        if (studioState) {
            if (!(studioState.file in files)) studioState.file = names[0];
            studioState.code = files[studioState.file];
            activeFile = studioState.file;
        }
    } else if (!(cur in files)) {
        switchFile(names[0], true);
    } else if (files[cur] !== el.codeTextarea.value) {
        const a = el.codeTextarea.selectionStart, b = el.codeTextarea.selectionEnd;
        el.codeTextarea.value = files[cur];
        el.codeTextarea.setSelectionRange(Math.min(a, files[cur].length), Math.min(b, files[cur].length));
        if (codeHist) codeHist.check();
        diagnostics = [];
        renderEditor(); updateCursorStatus(); scheduleCheck(300);
    }
    if (names.join("\n") !== before) renderExplorer();
}
function saveStudio() {
    if (!el.codeTextarea) return;
    const stored = readStoredStudio();
    const { files, changedHere } = mergeStudio(stored);
    if (changedHere || !stored) {
        const cur = inProblems() && studioState ? studioState.file : activeFile;
        try { localStorage.setItem(STUDIO_KEY, JSON.stringify({ files, active: cur })); }
        catch (_) { storageFailed(); return; }
    }
    applyStudio(files);
}
function saveStudioIfChanged() {
    clearTimeout(saveTimer);
    const mine = studioNow();
    const changed = Object.keys(mine).some((n) => mine[n] !== studioSynced[n]) || Object.keys(studioSynced).some((n) => !(n in mine));
    if (changed) saveStudio();
}
window.addEventListener("beforeunload", saveStudioIfChanged);
// phones often skip beforeunload when an app is switched away or killed
window.addEventListener("pagehide", saveStudioIfChanged);
document.addEventListener("visibilitychange", () => { if (document.hidden) saveStudioIfChanged(); });
// another tab saved: take its changes for every file this tab hasn't edited
window.addEventListener("storage", (e) => {
    if (e.key !== STUDIO_KEY || !e.newValue) return;
    let st = null;
    try { st = JSON.parse(e.newValue); } catch (_) { return; }
    if (!st || !st.files) return;
    applyStudio(mergeStudio(st).files);
});
