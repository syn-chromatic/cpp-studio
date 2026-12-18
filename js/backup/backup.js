"use strict";
// Backup: export and import of all code and progress.
// ---------- backup: export / import everything as one .json file ----------
const BK_NAME_RX = /^[A-Za-z0-9_.\-]{1,40}$/;
const RANK = { solved: 2, attempted: 1 };
function problemMeta() {
    const m = {};
    if (problemsIndex) problemsIndex.labs.forEach((l) => l.problems.forEach((e) => { if (e.uid) m[e.uid] = { lab: l.id, id: e.id, path: e.path, io: e.io }; }));
    return m;
}
function studioSnapshot() {
    const files = Object.assign({}, projectBuffers);
    let active = activeFile;
    if (appMode === "studio") files[activeFile] = el.codeTextarea.value;
    else if (studioState) { files[studioState.file] = studioState.code; active = studioState.file; }
    return { files, active };
}
function collectBackup() {
    saveProblemCode();
    const meta = problemMeta(), problems = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(PCODE)) continue;
        const uid = k.slice(PCODE.length), v = getSavedCode(uid);
        if (v && meta[uid] && v.code === starterFor({ io: { type: meta[uid].io === "file" ? "file" : "stdio" } })) continue; // opened but never edited
        if (v) problems[uid] = { lab: meta[uid] ? meta[uid].lab : null, problem: meta[uid] ? meta[uid].id : null, code: v.code, fingerprint: v.fp || null, savedAt: v.t ? new Date(v.t).toISOString() : null };
    }
    Object.keys(progress).forEach((uid) => {
        if (!problems[uid]) problems[uid] = { lab: meta[uid] ? meta[uid].lab : null, problem: meta[uid] ? meta[uid].id : null };
        problems[uid].status = progress[uid];
    });
    return { app: "cpp-studio", format: 1, exportedAt: new Date().toISOString(), studio: studioSnapshot(), problems };
}
const bkFileName = () => "cpp-studio-backup-" + new Date().toISOString().slice(0, 10) + ".json";
function bkSummary(b) {
    const files = Object.keys((b.studio && b.studio.files) || {}).length;
    const ps = Object.values(b.problems || {});
    const withCode = ps.filter((x) => typeof x.code === "string").length, solved = ps.filter((x) => x.status === "solved").length;
    const pl = (n, w) => n + " " + w + (n === 1 ? "" : "s");
    return [pl(files, "Studio file"), pl(withCode, "problem") + " with code", solved + " solved"];
}
let bkPending = null;
function openBackup() {
    const m = $("backupModal");
    m.classList.remove("hidden");
    bkPending = null;
    $("bkName").textContent = bkFileName();
    const fill = () => { $("bkChips").innerHTML = bkSummary(collectBackup()).map((t) => `<span class="bk-chip">${escapeHtml(t)}</span>`).join(""); };
    fill();
    ensureIndex().then(fill, () => {});
}
const closeBackup = () => { $("backupModal").classList.add("hidden"); bkPending = null; };
function exportBackup() {
    const data = JSON.stringify(collectBackup(), null, 1);
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = bkFileName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast("Backup downloaded", "success");
}
function confirmImportPopup() {
    let o = $("bkConfirm");
    if (!o) {
        o = document.createElement("div");
        o.id = "bkConfirm"; o.className = "bk-overlay bk-overlay2 hidden";
        o.innerHTML = `<div class="bk-card bk-card2" role="alertdialog" aria-modal="true" aria-labelledby="bkcTitle"><div class="bk-head"><span id="bkcTitle">Import this backup?</span><button class="bk-x" title="Cancel" aria-label="Cancel">&times;</button></div><div id="bkcBody"></div></div>`;
        document.body.appendChild(o);
        o.addEventListener("click", (e) => { if (e.target === o || e.target.closest(".bk-x")) closeImportPopup(); });
    }
    o.classList.remove("hidden");
    return $("bkcBody");
}
function closeImportPopup() { const o = $("bkConfirm"); if (o) o.classList.add("hidden"); bkPending = null; }
async function previewImport(file) {
    const pv = confirmImportPopup();
    pv.innerHTML = `<p class="bk-m">Reading ${escapeHtml(file.name)}&hellip;</p>`;
    let b;
    try { b = JSON.parse(await file.text()); } catch (_) { b = null; }
    if (!b || b.app !== "cpp-studio" || typeof b.problems !== "object" || typeof b.studio !== "object") {
        pv.innerHTML = `<p class="bk-err">That file isn't a C++ Studio backup.</p><div class="bk-row"><button id="bkCancelImport" class="bk-btn">OK</button></div>`;
        $("bkCancelImport").addEventListener("click", closeImportPopup);
        return;
    }
    try { await ensureIndex(); } catch (_) {}
    const meta = problemMeta(), cur = studioSnapshot();
    const files = Object.keys((b.studio && b.studio.files) || {}).filter((n) => BK_NAME_RX.test(n) && typeof b.studio.files[n] === "string");
    const replacedFiles = files.filter((n) => cur.files[n] !== undefined && cur.files[n] !== b.studio.files[n]).length;
    const uids = Object.keys(b.problems).filter((u) => b.problems[u] && typeof b.problems[u] === "object");
    let replacedCode = 0, unknown = 0;
    const changedCheck = [];
    uids.forEach((u) => {
        const x = b.problems[u];
        if (!meta[u]) unknown++;
        if (typeof x.code === "string") {
            const here = getSavedCode(u);
            if (here && here.code !== x.code) replacedCode++;
            if (x.fingerprint && meta[u]) changedCheck.push(fetchJSON(PROBLEMS_BASE + meta[u].path + "/problem.json").then((p) => fingerprint(p) !== x.fingerprint, () => false));
        }
    });
    const updated = (await Promise.all(changedCheck)).filter(Boolean).length;
    const lines = [];
    if (replacedFiles) lines.push(`${replacedFiles} Studio file${replacedFiles === 1 ? "" : "s"} here will be replaced by the backup's version`);
    if (replacedCode) lines.push(`${replacedCode} problem${replacedCode === 1 ? "" : "s"} here ha${replacedCode === 1 ? "s" : "ve"} different code that will be replaced`);
    if (updated) lines.push(`${updated} problem${updated === 1 ? " was" : "s were"} updated on the site since this backup was made`);
    if (unknown) lines.push(`${unknown} problem${unknown === 1 ? " is" : "s are"} no longer on the site (kept, but not shown)`);
    const when = b.exportedAt ? new Date(b.exportedAt).toLocaleString() : "unknown date";
    bkPending = b;
    pv.innerHTML = `<div><div class="bk-pv-name">${escapeHtml(file.name)} <span>&middot; ${escapeHtml(when)}</span></div>
        <div class="bk-chips">${bkSummary(b).map((t) => `<span class="bk-chip">${escapeHtml(t)}</span>`).join("")}</div>
        ${lines.length ? `<ul class="bk-warn">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>` : `<p class="bk-m">Nothing here will be overwritten.</p>`}
        <p class="bk-m">Items in the backup replace the ones here with the same name. Everything else stays.</p>
        <div class="bk-row bk-row-end"><button id="bkCancelImport" class="bk-btn">Cancel</button><button id="bkDoImport" class="bk-btn bk-warnbtn">Import</button></div></div>`;
    $("bkDoImport").addEventListener("click", applyImport);
    $("bkCancelImport").addEventListener("click", closeImportPopup);
    $("bkDoImport").focus();
}
function applyImport() {
    const b = bkPending;
    if (!b) return;
    // Studio files: the backup's version wins; other files here are kept
    const files = Object.keys(b.studio.files || {}).filter((n) => BK_NAME_RX.test(n) && typeof b.studio.files[n] === "string");
    if (appMode === "studio") projectBuffers[activeFile] = el.codeTextarea.value;
    else if (studioState) projectBuffers[studioState.file] = studioState.code;
    files.forEach((n) => { projectBuffers[n] = b.studio.files[n]; if (codeHist && !(appMode === "studio" && n === activeFile)) codeHist.drop(n); });
    if (appMode === "studio") {
        if (files.includes(activeFile)) { el.codeTextarea.value = projectBuffers[activeFile]; codeHist.check(); handleCodeInput(); }
        renderExplorer();
        saveStudio();
    } else {
        if (studioState && files.includes(studioState.file)) studioState.code = projectBuffers[studioState.file];
        renderExplorer();
        saveStudio();
    }
    // Problems: the backup's code wins; progress keeps the better of the two (solved beats attempted)
    let nCode = 0;
    Object.keys(b.problems).forEach((u) => {
        const x = b.problems[u];
        if (!x || typeof x !== "object") return;
        if (typeof x.code === "string") {
            lsSet(PCODE + u, JSON.stringify({ code: x.code, fp: x.fingerprint || null, t: x.savedAt ? Date.parse(x.savedAt) || Date.now() : Date.now() }));
            nCode++;
        }
        if (RANK[x.status] && (RANK[x.status] || 0) > (RANK[progress[u]] || 0)) progress[u] = x.status;
    });
    saveProgress();
    if (appMode === "problems" && currentProblem) {
        const v = getSavedCode(currentProblem.uid);
        if (v && v.code !== el.codeTextarea.value) { el.codeTextarea.value = v.code; codeHist.check(); handleCodeInput(); }
        renderNav();
    }
    closeImportPopup();
    closeBackup();
    showToast(`Imported ${files.length} Studio file${files.length === 1 ? "" : "s"} and ${nCode} problem${nCode === 1 ? "" : "s"}`, "success");
}
function initBackup() {
    const m = document.createElement("div");
    m.id = "backupModal"; m.className = "bk-overlay hidden";
    m.innerHTML = `<div class="bk-card" role="dialog" aria-modal="true" aria-labelledby="bkTitle">
        <div class="bk-head"><span id="bkTitle">Backup your work</span><button class="bk-x" title="Close" aria-label="Close">&times;</button></div>
        <p class="bk-m">Your code and progress are saved only in this browser. Download a backup to keep it safe or to move it to another device.</p>
        <div class="bk-chips" id="bkChips"></div>
        <div class="bk-sec"><div class="bk-h">&#8681; Export</div>
            <p class="bk-m">Downloads <code id="bkName"></code>: your Studio files, your code for every problem, and which problems you solved.</p>
            <div class="bk-row"><button id="bkExport" class="bk-btn bk-primary">Download backup</button></div></div>
        <div class="bk-sec"><div class="bk-h">&#8679; Import</div>
            <p class="bk-m">Choose a backup file. You'll see what's inside before anything changes.</p>
            <div class="bk-row"><button id="bkChoose" class="bk-btn">Choose file&hellip;</button><input type="file" id="bkFile" accept=".json,application/json" hidden></div>
            </div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest(".bk-x")) closeBackup(); });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const c = $("bkConfirm");
        if (c && !c.classList.contains("hidden")) closeImportPopup();
        else if (!m.classList.contains("hidden")) closeBackup();
    });
    $("bkExport").addEventListener("click", exportBackup);
    $("bkChoose").addEventListener("click", () => $("bkFile").click());
    $("bkFile").addEventListener("change", () => { const f = $("bkFile").files[0]; $("bkFile").value = ""; if (f) previewImport(f); });
    $("backupBtn").addEventListener("click", openBackup);
}
