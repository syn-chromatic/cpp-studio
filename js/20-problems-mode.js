"use strict";

// =================================================================
// 11. PROBLEMS MODE (problem map, statements, tests, in.txt/out.txt)
// Problem data lives in ./problems/ (see problems/README.md).
// =================================================================
const PROBLEMS_BASE = "problems/";
const SUPDIG = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
let appMode = "studio";             // studio | problems
let problemsIndex = null;
let curLab = 1;
let currentProblem = null;
let studioState = null;             // {file, code, stdin} saved while in Problems mode
let testResults = [];
let openTest = -1;
let testRun = null;
let progress = {};

const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { storageFailed(); } };
const PCODE = "cppstudio.pcode.";          // + problem uid -> {code, fp, t}
const PROG_KEY = "cppstudio.progress.v2";   // {uid: "solved" | "attempted"}
function fingerprint(p) { // changes when the statement, examples, I/O or limits change
    const str = JSON.stringify([p.statement, p.examples, p.io, p.limits]);
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
}
function getSavedCode(uid) { try { const v = JSON.parse(lsGet(PCODE + uid)); return v && typeof v.code === "string" ? v : null; } catch (_) { return null; } }
function uidOf(lab, id) {
    const l = problemsIndex && problemsIndex.labs.find((x) => x.id === lab);
    const e = l && l.problems.find((q) => q.id === id);
    return e && e.uid ? e.uid : lab + "/" + id;
}
const sup = (t) => String(t).replace(/\^(-?\d+)/g, (m, d) => d.split("").map((c) => SUPDIG[c] || c).join(""));
const normLines = (t) => String(t).replace(/\r\n/g, "\n").split("\n").map((l) => l.replace(/[ \t\r]+$/, "")).join("\n").replace(/\n+$/, "");

async function fetchText(url) {
    let r;
    try { r = await fetch(url, { cache: "no-cache" }); }
    catch (err) {
        throw new Error(location.protocol === "file:"
            ? "Problems cannot be loaded when the page is opened as a file. Serve the folder with a web server (for example GitHub Pages, or: python -m http.server)."
            : "Network error while loading " + url);
    }
    if (!r.ok) throw new Error("Could not load " + url + " (HTTP " + r.status + ")");
    return r.text();
}
const fetchJSON = async (url) => JSON.parse(await fetchText(url));

function starterFor(p) {
    if (p.io.type === "file") {
        return '#include <fstream>\n\nint main() {\n    std::ifstream fin("in.txt");\n    std::ofstream fout("out.txt");\n\n    return 0;\n}\n';
    }
    return "#include <iostream>\n\nint main() {\n    \n    return 0;\n}\n";
}

function problemKey(lab, id) { return uidOf(lab, id); }
function statusOf(lab, id) { return progress[problemKey(lab, id)] || "new"; }
// merge with what another tab may have saved: "solved" always beats "attempted"
function mergeProgress(other) {
    Object.keys(other || {}).forEach((u) => { if ((RANK[other[u]] || 0) > (RANK[progress[u]] || 0)) progress[u] = other[u]; });
}
function saveProgress() {
    try { mergeProgress(JSON.parse(lsGet(PROG_KEY) || "{}")); } catch (_) {}
    lsSet(PROG_KEY, JSON.stringify(progress));
}
let editorUid = null; // which problem's code is in the editor right now (null while Studio code is there)
function saveProblemCode() {
    if (currentProblem && appMode === "problems" && editorUid === currentProblem.uid) lsSet(PCODE + currentProblem.uid, JSON.stringify({ code: el.codeTextarea.value, fp: currentProblem._fp, t: Date.now() }));
}

// ---------- navigation ----------
function renderNav() {
    if (!problemsIndex) return;
    const labs = problemsIndex.labs;
    $("labTabs").innerHTML = labs.map((l) => {
        const solved = l.problems.filter((p) => statusOf(l.id, p.id) === "solved").length;
        return `<button class="lab-tab${l.id === curLab ? " active" : ""}" data-lab="${l.id}">${escapeHtml(l.title)}<span class="lab-count${solved === l.problems.length ? " full" : ""}">${solved}/${l.problems.length}</span></button>`;
    }).join("");
    const lab = labs.find((l) => l.id === curLab);
    $("problemGrid").innerHTML = lab.problems.map((p) => {
        const st = statusOf(lab.id, p.id);
        const cur = currentProblem && currentProblem.lab === lab.id && currentProblem.id === p.id;
        const extra = (p.tests === "generated" ? " - custom tests" : "") + (p.io === "file" ? " - in.txt/out.txt" : "");
        return `<button class="pcell ${st}${cur ? " current" : ""}" data-id="${escapeHtml(p.id)}" title="${escapeHtml(`Problem ${p.id} - ${st}${extra}`)}">${escapeHtml(p.id)}${p.tests === "generated" ? '<i class="mk-custom"></i>' : ""}${p.io === "file" ? '<i class="mk-file"></i>' : ""}</button>`;
    }).join("");
    const g = $("problemGrid"), c = g.querySelector(".current");
    if (c && g.scrollWidth > g.clientWidth) g.scrollLeft = c.offsetLeft - (g.clientWidth - c.offsetWidth) / 2;
}

function neighbours() {
    const flat = [];
    problemsIndex.labs.forEach((l) => l.problems.forEach((p) => flat.push({ lab: l.id, id: p.id })));
    const i = flat.findIndex((x) => currentProblem && x.lab === currentProblem.lab && x.id === currentProblem.id);
    return { prev: flat[i - 1] || null, next: flat[i + 1] || null, pos: i + 1, total: flat.length };
}

// ---------- statement ----------
function renderStatement() {
    const p = currentProblem;
    const nb = neighbours();
    $("ppBarTitle").textContent = p.title;
    const isFile = p.io.type === "file";
    const lblIn = isFile ? "in.txt:" : "standard input:";
    const lblOut = isFile ? "out.txt:" : "standard output:";
    const parts = p.statement.map((b) => {
        if (b.text !== undefined) return `<p>${escapeHtml(sup(b.text))}</p>`;
        if (b.heading !== undefined) return `<h3>${escapeHtml(b.heading)}</h3>`;
        if (b.picture !== undefined) return `<img class="pp-pic" src="${escapeHtml(p._base + b.picture)}" alt="Illustration for problem ${escapeHtml(p.id)}">`;
        const ex = p.examples[b.example - 1];
        if (!ex) return "";
        return `<div class="pp-ex"><div><div class="pp-lbl">${lblIn}</div><pre class="pp-pre">${escapeHtml(ex.input)}</pre></div><div><div class="pp-lbl">${lblOut}</div><pre class="pp-pre">${escapeHtml(ex.output)}</pre></div></div>`;
    });
    const custom = p.tests.origin === "generated";
    const badge = custom
        ? `<span class="tests-badge custom" title="${escapeHtml(p.tests.note)}">&#9888; Custom tests: not the original acm.vgtu.lt tests</span>`
        : `<span class="tests-badge" title="These are the tests shown on the original acm.vgtu.lt site.">Original tests</span>`;
    $("problemPane").innerHTML =
        `<div class="pp-top"><button id="ppPrev"${nb.prev ? "" : " disabled"}>&larr;</button><span>Lab ${p.lab} &middot; ${nb.pos} / ${nb.total}</span><button id="ppNext"${nb.next ? "" : " disabled"}>&rarr;</button></div>` +
        `<h1>${escapeHtml(p.title)}</h1>` +
        `<div class="pp-meta">Input file name: <b>${escapeHtml(p.io.input)}</b><br>Output file name: <b>${escapeHtml(p.io.output)}</b><br>Time limit: <b>${escapeHtml(p.limits.time)}</b> &nbsp; Memory limit: <b>${escapeHtml(p.limits.memory)}</b></div>` +
        badge + `<div style="height:1px;background:var(--bg-input);margin:14px 0"></div>` + parts.join("");
    $("ppPrev").onclick = () => { if (nb.prev) openProblem(nb.prev.lab, nb.prev.id); };
    $("ppNext").onclick = () => { if (nb.next) openProblem(nb.next.lab, nb.next.id); };
    $("problemPane").scrollTop = 0;
}

// ---------- tests data ----------
async function getCase(i) {
    const p = currentProblem;
    const c = p.tests.cases[i];
    if (!p._cache[i]) {
        const base = p._base;
        const [input, output] = await Promise.all([fetchText(base + c.in), fetchText(base + c.out)]);
        p._cache[i] = { input, output };
    }
    return p._cache[i];
}

// ---------- default input picker:  ‹ [ Test 5 · 6 of 14 ▾ ] ›  ----------
// It always mirrors the text box: a preset whose input matches exactly, "Custom" after edits, "No input" when empty.
let presetList = [];      // [{label, get: () => Promise<string>, text?}]
let presetFrom = -1;      // last preset put in the box (for "Custom · from Test 5" and the arrows)
const normInput = (t) => (t || "").replace(/\r\n/g, "\n").replace(/\s+$/, "");
function stdinLabelHtml(isFile) {
    const c = (t) => `<code style="color:var(--syntax-variable);">${t}</code>`;
    return isFile
        ? `<span class="sl-long">Contents of ${c("in.txt")} (your program reads this file; its ${c("out.txt")} is shown in Output):</span><span class="sl-short">Input (${c("in.txt")})</span>`
        : `<span class="sl-long">STDIN is passed to ${c("std::cin")}:</span><span class="sl-short">Input (${c("std::cin")})</span>`;
}
function renderStdinPresets() {
    const p = currentProblem;
    const isFile = p.io.type === "file";
    $("stdinTabLabel").textContent = isFile ? "in.txt" : "Stdin";
    $("stdinLabel").innerHTML = stdinLabelHtml(isFile);
    presetList = [];
    p.examples.forEach((e, i) => { if ((e.input || "").trim()) presetList.push({ label: `Example ${i + 1}`, text: e.input, get: () => Promise.resolve(e.input) }); });
    p.tests.cases.forEach((c, i) => {
        if (c.source === "example" || c.hide_preset) return;
        const item = { label: c.name, get: () => getCase(i).then((x) => (item.text = x.input)) };
        presetList.push(item);
    });
    presetFrom = -1;
    const box = $("stdinPresets");
    if (!presetList.length) { box.innerHTML = `<span>This problem reads no input.</span>`; return; }
    box.innerHTML = `<span class="sp-label">Default input</span>
        <button type="button" class="sp-arrow" data-step="-1" aria-label="Previous input">&#8249;</button>
        <span class="sp-pick"><span class="sp-show" aria-hidden="true"></span><svg class="sp-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6l6 -6"/></svg>
            <select class="sp-select" aria-label="Default input">${presetList.map((it, i) => `<option value="${i}">${escapeHtml(it.label)}</option>`).join("")}
            <option value="none">No input</option><option value="custom" hidden>Custom</option></select></span>
        <button type="button" class="sp-arrow" data-step="1" aria-label="Next input">&#8250;</button>`;
    syncPresetPicker();
    // fetch the tests' inputs in the background so the picker can recognise them in the box
    Promise.all(presetList.map((it) => it.get().catch(() => null))).then(() => { if (currentProblem === p) syncPresetPicker(); });
}
function syncPresetPicker() {
    const show = document.querySelector("#stdinPresets .sp-show"), sel = document.querySelector("#stdinPresets .sp-select");
    if (!show || !sel) return;
    const v = normInput(el.stdinInput.value);
    const n = presetList.length;
    let i = -1;
    if (v) {
        if (presetFrom >= 0 && presetList[presetFrom].text !== undefined && normInput(presetList[presetFrom].text) === v) i = presetFrom;
        else i = presetList.findIndex((it) => it.text !== undefined && normInput(it.text) === v);
    }
    const isFile = currentProblem && currentProblem.io.type === "file";
    const small = window.matchMedia("(max-width: 768px)").matches;
    if (i >= 0) {
        presetFrom = i;
        show.innerHTML = `<span class="sp-name">${escapeHtml(presetList[i].label)}</span><span class="sp-meta"> · ${small ? `${i + 1}/${n}` : `${i + 1} of ${n}`}</span>`;
        sel.value = String(i);
    } else if (v) {
        show.innerHTML = `<span class="sp-dim">Custom</span>${presetFrom >= 0 ? `<span class="sp-meta"> · from ${escapeHtml(presetList[presetFrom].label)}</span>` : ""}`;
        sel.value = "custom";
    } else {
        show.innerHTML = `<span class="sp-dim">No input</span><span class="sp-meta"> · ${isFile ? "empty in.txt" : "type in Output"}</span>`;
        sel.value = "none";
    }
    show.parentElement.title = show.textContent;
}
function choosePreset(i) {
    if (i < 0) { presetFrom = -1; setStdin(""); return; }
    presetFrom = i;
    presetList[i].get().then((t) => { if (presetFrom === i) setStdin(t); }).catch((err) => showToast(`Couldn't load ${presetList[i].label}: ${err.message}`, "error"));
}

function setStdin(text) {
    el.stdinInput.value = text;
    el.stdinInput.dispatchEvent(new Event("input"));
    switchPanel("stdin");
}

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
    if (phase === "loading" || phase === "compiling" || phase === "running" || (testRun && !testRun.finished)) return;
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
        el.outputConsole.innerHTML = `<span style="color:var(--accent-sky);">Loading the C++17 compiler (Clang/LLVM for WebAssembly)...</span>`;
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
    if (!res.internal && file === activeFile && code === el.codeTextarea.value) setDiagnostics(parseClangDiagnostics(res.stderr, file), code);
    if (!res.ok) {
        showCompileFailure(res.internal ? "Internal compiler failure: " + res.stderr : (res.stderr.trim() || "Compilation failed."), compileMs, "clang++ -std=c++17");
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

// ---------- open a problem / switch modes ----------
async function openProblem(lab, id) {
    if (!problemsIndex) return;
    if (testRun && !testRun.finished) { showToast("Stop the running tests first", "info"); return; }
    if (phase === "running" || phase === "compiling") { showToast("Stop the current run first", "info"); return; }
    const labEntry = problemsIndex.labs.find((l) => l.id === lab) || problemsIndex.labs[0];
    const entry = labEntry.problems.find((q) => q.id === id) || labEntry.problems[0];
    let p;
    try { p = await fetchJSON(PROBLEMS_BASE + entry.path + "/problem.json"); }
    catch (err) {
        showNotice("problems-load", "error", `<strong>Could not load the problem:</strong> ${escapeHtml(err.message)}`, [{ label: "Dismiss", fn: () => clearNotice("problems-load") }]);
        return;
    }
    clearNotice("problems-load");
    saveProblemCode();
    p._base = PROBLEMS_BASE + entry.path + "/";
    p.uid = p.uid || entry.uid || labEntry.id + "/" + entry.id;
    p._fp = fingerprint(p);
    p._cache = {};
    currentProblem = p;
    curLab = labEntry.id;
    openTest = -1;
    testResults = p.tests.cases.map(() => ({ status: "idle" }));
    lsSet("cppstudio.last", labEntry.id + "/" + entry.id);
    const saved = getSavedCode(p.uid);
    el.codeTextarea.value = saved ? saved.code : starterFor(p);
    editorUid = p.uid;
    codeHist.use("p:" + p.uid);
    if (saved && saved.fp && saved.fp !== p._fp) showToast("This problem was updated since your code was saved. Check the statement again.", "info");
    el.stdinInput.value = "";
    el.stdinInput.dispatchEvent(new Event("input"));
    stdinHist.reset();
    el.execMetaBar.classList.add("hidden");
    el.outputConsole.innerHTML = `<span style="color:var(--text-muted);">Problem ${escapeHtml(p.id)} loaded.<span class="oc-gap"></span><strong style="color:var(--accent-green-hover);">Run (Ctrl+Enter)</strong> runs your code with the Stdin tab.<span class="oc-gap"></span><strong style="color:var(--accent-green-hover);">Run all tests</strong> checks every test.</span>`;
    diagnostics = [];
    checkState = "off";
    handleCodeInput();
    el.modifiedDot.classList.add("hidden");
    renderNav();
    renderStatement();
    renderStdinPresets();
    renderTests();
}

async function setMode(mode) {
    if (mode === appMode) return;
    if (phase === "running" || phase === "compiling" || (testRun && !testRun.finished)) { showToast("Stop the current run first", "info"); return; }
    if (mode === "problems") {
        if (!problemsIndex) {
            try { await ensureIndex(); }
            catch (err) {
                showNotice("problems-load", "error", `<strong>Problems mode is unavailable:</strong> ${escapeHtml(err.message)}`, [{ label: "Dismiss", fn: () => clearNotice("problems-load") }]);
                return;
            }
        }
        clearNotice("problems-load");
        saveStudioIfChanged(); // don't leave the last keystrokes only in memory
        studioState = { file: activeFile, code: el.codeTextarea.value, stdin: el.stdinInput.value, editorWidth: $("editorPane").style.width };
        if (!window.matchMedia("(max-width: 900px)").matches) $("editorPane").style.width = "44%";
        appMode = "problems";
        document.body.classList.add("mode-problems");
        $("modeProblems").classList.add("active"); $("modeStudio").classList.remove("active");
        const last = (lsGet("cppstudio.last") || "1/1.0").split("/");
        const lab = parseInt(last[0], 10) || 1;
        await openProblem(lab, last.slice(1).join("/"));
    } else {
        saveProblemCode();
        editorUid = null;
        appMode = "studio";
        document.body.classList.remove("mode-problems");
        $("modeStudio").classList.add("active"); $("modeProblems").classList.remove("active");
        $("editorPane").style.width = studioState.editorWidth;
        projectBuffers[studioState.file] = studioState.code;
        el.codeTextarea.value = studioState.code;
        codeHist.use(studioState.file);
        el.stdinInput.value = studioState.stdin;
        el.stdinInput.dispatchEvent(new Event("input"));
        stdinHist.reset();
        $("stdinTabLabel").textContent = "Stdin";
        $("stdinLabel").innerHTML = stdinLabelHtml(false);
        $("stdinPresets").innerHTML = "";
        const act = document.querySelector(".panel-tab.active");
        if (act && act.dataset.panel === "tests") switchPanel("output");
        el.outputConsole.innerHTML = `<span style="color:var(--text-muted);">[C++ Studio] Studio mode.<span class="oc-gap"></span>Press <strong style="color:var(--accent-green-hover);">Run (Ctrl+Enter)</strong> to compile and execute C++17 locally in your browser.</span>`;
        el.execMetaBar.classList.add("hidden");
        diagnostics = [];
        checkState = "off";
        handleCodeInput();
        el.modifiedDot.classList.add("hidden");
    }
    lsSet("cppstudio.mode", mode);
}

// ---------- problem index + one-time move of old saves (keyed by lab/number) to permanent uids ----------
async function ensureIndex() {
    if (problemsIndex) return problemsIndex;
    const idx = await fetchJSON(PROBLEMS_BASE + "index.json");
    problemsIndex = idx;
    let old = {};
    try { old = JSON.parse(lsGet("cppstudio.progress.v1") || "{}") || {}; } catch (_) {}
    idx.labs.forEach((l) => l.problems.forEach((e) => {
        if (!e.uid) return;
        const k = l.id + "/" + e.id;
        if (old[k] && !progress[e.uid]) progress[e.uid] = old[k];
        const oc = lsGet("cppstudio.code." + k);
        if (oc !== null) {
            if (lsGet(PCODE + e.uid) === null) lsSet(PCODE + e.uid, JSON.stringify({ code: oc, t: Date.now() }));
            try { localStorage.removeItem("cppstudio.code." + k); } catch (_) {}
        }
    }));
    if (Object.keys(old).length) { saveProgress(); try { localStorage.removeItem("cppstudio.progress.v1"); } catch (_) {} }
    return idx;
}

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

function initProblems() {
    try { progress = JSON.parse(lsGet(PROG_KEY) || "{}") || {}; } catch (_) { progress = {}; }
    initBackup();
    $("modeStudio").addEventListener("click", () => setMode("studio"));
    $("modeProblems").addEventListener("click", () => setMode("problems"));
    $("runTestsBtn").addEventListener("click", runAllTests);
    $("labTabs").addEventListener("click", (e) => {
        const b = e.target.closest("[data-lab]");
        if (!b) return;
        curLab = parseInt(b.dataset.lab, 10);
        renderNav();
    });
    $("problemGrid").addEventListener("click", (e) => {
        const b = e.target.closest("[data-id]");
        if (b) openProblem(curLab, b.dataset.id);
    });
    $("testsWrap").addEventListener("click", (e) => {
        const use = e.target.closest("[data-useinput]");
        if (use) {
            const i = parseInt(use.dataset.useinput, 10);
            getCase(i).then((c) => { setStdin(c.input); showToast("Test input copied to the Stdin tab", "info"); });
            return;
        }
        const row = e.target.closest(".test-row");
        if (row) { const i = parseInt(row.dataset.i, 10); openTest = openTest === i ? -1 : i; renderTests(); }
    });
    $("stdinPresets").addEventListener("click", (e) => {
        const b = e.target.closest(".sp-arrow");
        if (!b || !currentProblem || !presetList.length) return;
        const n = presetList.length, step = parseInt(b.dataset.step, 10);
        const v = normInput(el.stdinInput.value);
        const cur = v ? presetFrom : -1;    // custom: carry on from the last preset; empty: start at either end
        choosePreset(cur < 0 ? (step > 0 ? 0 : n - 1) : (cur + step + n) % n);
    });
    $("stdinPresets").addEventListener("change", (e) => {
        if (!e.target.classList.contains("sp-select")) return;
        const v = e.target.value;
        if (v === "none") choosePreset(-1);
        else if (v !== "custom") choosePreset(parseInt(v, 10));
    });
    el.stdinInput.addEventListener("input", () => { if (appMode === "problems") syncPresetPicker(); });
    window.addEventListener("resize", () => { if (appMode === "problems") syncPresetPicker(); });
    // every edit (typing, auto-indent, brackets, Format, suggestions, undo/redo...) saves; loading a problem doesn't
    // another tab saved progress or this problem's code: take it in
    window.addEventListener("storage", (e) => {
        if (!e.key || !e.newValue) return;
        if (e.key === PROG_KEY) {
            try { mergeProgress(JSON.parse(e.newValue)); } catch (_) { return; }
            if (problemsIndex) renderNav();
        } else if (appMode === "problems" && currentProblem && editorUid === currentProblem.uid && e.key === PCODE + currentProblem.uid) {
            const v = getSavedCode(currentProblem.uid);
            if (v && v.code !== el.codeTextarea.value) {
                const a = el.codeTextarea.selectionStart;
                el.codeTextarea.value = v.code;
                el.codeTextarea.setSelectionRange(Math.min(a, v.code.length), Math.min(a, v.code.length));
                handleCodeInput();
            }
        }
    });
    el.codeTextarea.addEventListener("codechange", () => {
        if (appMode !== "problems" || !currentProblem || editorUid !== currentProblem.uid) return;
        const saved = getSavedCode(currentProblem.uid), code = el.codeTextarea.value;
        if (saved ? saved.code === code : code === starterFor(currentProblem)) return;
        saveProblemCode();
    });
    // Reset restores the problem's starter code in Problems mode
    document.querySelector(".tab-actions").addEventListener("click", (e) => {
        if (appMode !== "problems" || !e.target.closest("#resetBtn")) return;
        e.stopPropagation();
        if (!currentProblem) return;
        confirmPop($("resetBtn"), `Reset <b>${escapeHtml(currentProblem.title)}</b> to the starter code? Your code for this problem will be replaced.`, "Reset", doProblemReset);
    }, true);
    function doProblemReset() {
        el.codeTextarea.value = starterFor(currentProblem);
        saveProblemCode();
        diagnostics = [];
        checkState = "off";
        handleCodeInput();
        el.modifiedDot.classList.add("hidden");
        showToast("Reset to the starter code (Ctrl+Z to undo)", "info");
    }
    if (lsGet("cppstudio.mode") === "problems") setMode("problems");
    // ---- mobile: draggable / collapsible panes ----
    const mob = () => window.matchMedia("(max-width: 768px)").matches;
    const ws = $("workspace"), term = document.querySelector(".terminal-pane"), pp = $("problemPane"), ppBar = $("ppBar");
    function barDrag(bar, onDrag, onTap) {
        let sy = 0, moved = false, on = false;
        bar.addEventListener("pointerdown", (e) => { on = true; moved = false; sy = e.clientY; try { bar.setPointerCapture(e.pointerId); } catch (_) {} });
        bar.addEventListener("pointermove", (e) => { if (!on) return; if (Math.abs(e.clientY - sy) > 6) moved = true; if (moved) onDrag(e.clientY); });
        bar.addEventListener("pointerup", () => { if (on && !moved) onTap(); on = false; });
        bar.addEventListener("pointercancel", () => { on = false; });
    }
    barDrag($("splitResizer"), (y) => {
        if (!mob()) return;
        const r = ws.getBoundingClientRect();
        const h = Math.max(34, Math.min(r.height - 150, r.bottom - y - 9));
        term.style.setProperty("--term-h", h + "px");
        term.classList.remove("collapsed");
    }, () => { if (mob()) term.classList.toggle("collapsed"); });
    barDrag(ppBar, (y) => {
        if (!mob()) return;
        const r = ws.getBoundingClientRect();
        const h = Math.max(0, Math.min(r.height - 200, y - r.top - 15));
        if (h < 40) { pp.classList.add("collapsed"); ppBar.classList.add("collapsed"); }
        else { pp.classList.remove("collapsed"); ppBar.classList.remove("collapsed"); pp.style.setProperty("--pp-h", h + "px"); }
    }, () => {
        const c = pp.classList.toggle("collapsed"); ppBar.classList.toggle("collapsed", c);
        if (!c && pp.getBoundingClientRect().height < 60) pp.style.removeProperty("--pp-h");
    });
    // keyboard open (editor focused on a phone): hide the output area so the editor gets the room
    const vv = window.visualViewport;
    const syncVV = () => {
        if (!vv) return;
        document.documentElement.style.setProperty("--vvh", vv.height + "px");
        if (document.body.classList.contains("kb-open")) window.scrollTo(0, 0);
    };
    if (vv) { vv.addEventListener("resize", syncVV); vv.addEventListener("scroll", syncVV); }
    el.codeTextarea.addEventListener("focus", () => { if (!mob()) return; syncVV(); document.body.classList.add("kb-open"); });
    el.codeTextarea.addEventListener("blur", () => document.body.classList.remove("kb-open"));
    const expandTerm = () => term.classList.remove("collapsed");
    document.querySelector(".panel-tabs").addEventListener("click", expandTerm);
    $("runBtn").addEventListener("click", expandTerm);
    $("runTestsBtn").addEventListener("click", expandTerm);

    const explorer = document.querySelector(".explorer");
    // phones/narrow screens: a "Files" button in the editor header slides the explorer out
    const filesBtn = document.createElement("button");
    filesBtn.className = "files-btn"; filesBtn.type = "button"; filesBtn.title = "Show your files";
    filesBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span>Files</span>';
    document.querySelector(".tab-bar").insertBefore(filesBtn, document.querySelector(".active-tab"));
    const setExplorer = (on) => {
        const hd = document.querySelector("header.topbar");
        explorer.style.top = (hd ? hd.getBoundingClientRect().bottom : 44) + "px";
        document.body.classList.toggle("explorer-open", on);
    };
    filesBtn.addEventListener("click", () => setExplorer(!document.body.classList.contains("explorer-open")));
    // tapping anywhere outside the open drawer closes it (adding/removing files inside keeps it open)
    document.addEventListener("pointerdown", (e) => {
        if (!document.body.classList.contains("explorer-open")) return;
        if (explorer.contains(e.target) || filesBtn.contains(e.target) || e.target.closest(".confirm-pop") || e.target.closest(".file-menu")) return;
        setExplorer(false);
    }, true);
    explorer.querySelector(".explorer-body").addEventListener("click", (e) => {
        if (e.target.closest(".file-item") && !e.target.closest("[data-menu]") && !e.target.closest(".fx-input")) document.body.classList.remove("explorer-open");
    });
    // panel tabs: mark the first tab of each row and whether the strip wrapped onto two rows
    const tabList = document.querySelector(".panel-tab-list"), tabBar = document.querySelector(".panel-tabs");
    const syncTabRows = () => {
        const tabs = [...tabList.querySelectorAll(".panel-tab")].filter((t) => t.offsetParent);
        let lastTop = null, rows = 0;
        tabs.forEach((t) => { const top = t.offsetTop; const start = lastTop === null || top > lastTop + 4; t.classList.toggle("row-start", start); if (start) rows++; lastTop = top; });
        tabBar.classList.toggle("wrapped", rows > 1);
    };
    if (window.ResizeObserver) new ResizeObserver(syncTabRows).observe(tabList);
    window.addEventListener("resize", syncTabRows);
    new MutationObserver(syncTabRows).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    syncTabRows();
    // editor header: drop the shortcut hint, then the button labels, only when they really do not fit.
    // Decided from natural widths (measured with everything shown), so the result can't flip back and forth.
    const hBar = document.querySelector(".tab-bar"), hActs = hBar.querySelector(".tab-actions"), hTab = hBar.querySelector(".active-tab");
    let fitting = false;
    const fitHeader = () => {
        if (fitting) return;
        fitting = true;
        // measure the file name at its full natural width (never squeezed), then decide
        hTab.style.flexShrink = "0";
        hBar.classList.remove("nohint", "compact");
        const avail = hBar.clientWidth - parseFloat(getComputedStyle(hBar).paddingRight) - 2 - (filesBtn.offsetParent ? filesBtn.getBoundingClientRect().width + 8 : 0);
        const tabW = Math.ceil(hTab.getBoundingClientRect().width);
        const full = hActs.scrollWidth;
        hBar.classList.add("nohint");
        const noHint = hActs.scrollWidth;
        if (tabW + full <= avail) hBar.classList.remove("nohint");
        else if (tabW + noHint > avail) hBar.classList.add("compact");
        hTab.style.flexShrink = ""; // only matters when even the icons don't fit: then the name gets "…"
        requestAnimationFrame(() => { fitting = false; });
    };
    if (window.ResizeObserver) { let lastW = -1; new ResizeObserver(() => { const w = hBar.clientWidth; if (w !== lastW) { lastW = w; fitHeader(); } }).observe(hBar); }
    new MutationObserver(fitHeader).observe($("activeTabTitle"), { childList: true, characterData: true, subtree: true });
    new MutationObserver(fitHeader).observe($("modifiedDot"), { attributes: true, attributeFilter: ["class"] }); // the unsaved dot changes the name width
    fitHeader();
    const pill = document.querySelector(".toolchain-pill");
    const pop = document.createElement("div"); pop.className = "status-pop hidden"; document.body.appendChild(pop);
    let popTimer = 0;
    const fillPop = () => {
        const st = toolchain.state;
        const pct = el.headerPctBadge.textContent;
        pop.textContent = el.toolchainLabel.textContent + (st === "loading" ? " (" + pct + ")" : "");
        if (st === "idle" || st === "failed" || (st !== "ready" && st !== "loading")) {
            const b = document.createElement("button");
            b.textContent = st === "failed" ? "Retry load" : "Load compiler";
            b.addEventListener("click", (e) => { e.stopPropagation(); closePop(); el.preloadBtn.click(); });
            pop.appendChild(b);
        }
    };
    const closePop = () => { pop.classList.add("hidden"); clearInterval(popTimer); };
    pill.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!pop.classList.contains("hidden")) { closePop(); return; }
        fillPop();
        const r = pill.getBoundingClientRect();
        pop.classList.remove("hidden");
        pop.style.top = (r.bottom + 8) + "px";
        pop.style.left = Math.max(6, Math.min(r.left, window.innerWidth - pop.offsetWidth - 6)) + "px";
        clearInterval(popTimer);
        popTimer = setInterval(() => { if (toolchain.state === "loading" || toolchain.state === "ready") fillPop(); }, 400);
    });
    document.addEventListener("click", closePop);
    const gridEl = $("problemGrid"), gp = $("gridPrev"), gn = $("gridNext");
    const syncArrows = () => { gp.disabled = gridEl.scrollLeft <= 2; gn.disabled = gridEl.scrollLeft + gridEl.clientWidth >= gridEl.scrollWidth - 2; };
    gp.addEventListener("click", () => gridEl.scrollBy({ left: -gridEl.clientWidth * 0.75, behavior: "smooth" }));
    gn.addEventListener("click", () => gridEl.scrollBy({ left: gridEl.clientWidth * 0.75, behavior: "smooth" }));
    gridEl.addEventListener("scroll", syncArrows);
    window.addEventListener("resize", syncArrows);
    new MutationObserver(() => setTimeout(syncArrows, 50)).observe(gridEl, { childList: true });
    const hint = $("modeHint");
    const dismissHint = () => { hint.classList.add("hidden"); lsSet("cppstudio.hint", "1"); };
    if (!lsGet("cppstudio.hint") && appMode === "studio" && lsGet("cppstudio.mode") !== "problems") hint.classList.remove("hidden");
    hint.addEventListener("click", (e) => { dismissHint(); if (!e.target.closest(".x")) setMode("problems"); });
    $("modeProblems").addEventListener("click", dismissHint);
}
