"use strict";
// Problems mode state and its storage (code per problem, progress).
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
