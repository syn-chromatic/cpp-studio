"use strict";
// Parsing Clang's error and warning messages.
// =================================================================
// 5. DIAGNOSTICS (from the real compiler only)
// =================================================================
// Parses clang output ("file:L:C: error: msg" + source line + caret line) into exact ranges
function parseClangDiagnostics(stderr, fileName) {
    const lines = stderr.split("\n");
    const rx = /^(.+?):(\d+):(\d+): (fatal error|error|warning): (.*)$/;
    const noteRx = /^(.+?):(\d+):(\d+): note: (.*)$/;
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const m = rx.exec(lines[i]);
        if (!m || m[1] !== fileName) continue;
        let col = parseInt(m[3], 10);
        let len = 1;
        const markerLine = lines[i + 2] || "";
        if (/^\s*\|/.test(markerLine)) {
            const marker = markerLine.replace(/^\s*\|\s?/, "");
            const start = marker.search(/[~^]/);
            if (start >= 0) {
                col = start + 1;
                len = marker.slice(start).match(/^[~^]+/)[0].length;
            }
        }
        const notes = [];
        for (let j = i + 1; j < lines.length; j++) {
            if (rx.test(lines[j])) break;
            const nm = noteRx.exec(lines[j]);
            if (nm) notes.push(nm[1] === fileName ? `${nm[4]} (line ${nm[2]})` : nm[4]);
        }
        out.push({
            severity: m[4] === "warning" ? "warning" : "error",
            line: parseInt(m[2], 10),
            col,
            len,
            message: m[5],
            notes,
            source: "Clang " + cppStdName()
        });
    }
    return out;
}
