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
        // fix-its: Clang's exact "replace these characters with this" suggestions (-fdiagnostics-parseable-fixits).
        // Those right after the error are its own fix; those after a note are alternatives named by the note.
        const fixits = [];
        let cur = null;
        for (let j = i + 1; j < lines.length; j++) {
            if (rx.test(lines[j])) break;
            const nm = noteRx.exec(lines[j]);
            if (nm) { notes.push(nm[1] === fileName ? `${nm[4]} (line ${nm[2]})` : nm[4]); cur = { note: nm[4], noteFile: nm[1], edits: [] }; continue; }
            const fm = /^fix-it:"(.*)":\{(\d+):(\d+)-(\d+):(\d+)\}:"(.*)"$/.exec(lines[j]);
            if (!fm || fm[1] !== fileName) continue;
            const edit = { l1: +fm[2], c1: +fm[3], l2: +fm[4], c2: +fm[5], text: unescapeFixit(fm[6]) };
            if (cur) { if (!fixits.includes(cur)) fixits.push(cur); cur.edits.push(edit); }
            else { let own = fixits.find((f) => f.note === null); if (!own) fixits.unshift(own = { note: null, edits: [] }); own.edits.push(edit); }
        }
        out.push({
            severity: m[4] === "warning" ? "warning" : "error",
            line: parseInt(m[2], 10),
            col,
            len,
            message: m[5],
            notes,
            fixits,
            source: "Clang " + cppStdName()
        });
    }
    return out;
}

// fix-it text comes C-escaped (\\ \" \n \t, octal \ooo for other bytes)
function unescapeFixit(t) {
    const bytes = [];
    for (let i = 0; i < t.length; i++) {
        if (t[i] !== "\\") { for (const b of new TextEncoder().encode(t[i])) bytes.push(b); continue; }
        const n = t[++i];
        if (/[0-7]/.test(n)) { const o = /^[0-7]{1,3}/.exec(t.slice(i))[0]; bytes.push(parseInt(o, 8)); i += o.length - 1; }
        else bytes.push(({ n: 10, t: 9, r: 13 })[n] || n.charCodeAt(0));
    }
    return new TextDecoder().decode(new Uint8Array(bytes));
}
