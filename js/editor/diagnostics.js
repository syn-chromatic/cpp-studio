"use strict";
// Parsing Clang's error and warning messages.
// =================================================================
// 5. DIAGNOSTICS (from the real compiler only)
// =================================================================
// Clang's caret line draws a tab as spaces up to the next multiple of 8 and wide characters (emoji,
// CJK) as 2 columns. This turns such a column (0-based) into a character position on the real line.
const wideChar = (cp) => (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3)
    || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0x1f300 && cp <= 0x1faff);
function displayColToIndex(text, dcol) {
    let c = 0, i = 0;
    while (i < text.length && c < dcol) {
        const cp = text.codePointAt(i);
        c += cp === 9 ? 8 - (c % 8) : wideChar(cp) ? 2 : 1;
        i += cp > 0xffff ? 2 : 1;
    }
    return i + Math.max(0, dcol - c);
}
// Clang's "file:L:C" column counts bytes (UTF-8); this gives the character position (0-based)
function byteColToIndex(text, bcol) {
    let b = 0, i = 0;
    while (i < text.length && b < bcol) {
        const cp = text.codePointAt(i);
        b += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
        i += cp > 0xffff ? 2 : 1;
    }
    return i + Math.max(0, bcol - b);
}

// Parses clang output ("file:L:C: error: msg" + source line + caret line) into exact ranges.
// col and len are in characters of the code on screen (so tabs and non-English letters line up).
function parseClangDiagnostics(stderr, fileName, code) {
    const lines = stderr.split("\n");
    const src = typeof code === "string" ? code.split("\n") : null;
    const rx = /^(.+?):(\d+):(\d+): (fatal error|error|warning): (.*)$/;
    const noteRx = /^(.+?):(\d+):(\d+): note: (.*)$/;
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        let m = rx.exec(lines[i]);
        if (m && m[1] !== fileName && /^inc\//.test(m[1])) {
            // a too-new header (see the compiler worker): show it on the #include line in your file
            const via = /^In file included from (.+?):(\d+):$/.exec(lines[i - 1] || "");
            if (via && via[1] === fileName && src) {
                const ln = +via[2], t = src[ln - 1] || "", h = "<" + m[1].slice(4) + ">";
                const at = Math.max(0, t.indexOf(h));
                out.push({ severity: "error", line: ln, col: at + 1, len: at >= 0 && t.includes(h) ? h.length : 1, message: m[5],
                    notes: [], fixits: [], source: "Clang " + cppStdName() });
            }
            continue;
        }
        if (!m || m[1] !== fileName) continue;
        const text = src ? src[parseInt(m[2], 10) - 1] || "" : null;
        let col = parseInt(m[3], 10);
        if (text !== null) col = byteColToIndex(text, col - 1) + 1;
        let len = 1;
        const markerLine = lines[i + 2] || "";
        if (/^\s*\|/.test(markerLine)) {
            const marker = markerLine.replace(/^\s*\|\s?/, "");
            const start = marker.search(/[~^]/);
            if (start >= 0) {
                const mlen = marker.slice(start).match(/^[~^]+/)[0].length;
                if (text !== null) {
                    const a = displayColToIndex(text, start), z = displayColToIndex(text, start + mlen);
                    col = a + 1;
                    len = Math.max(1, z - a);
                } else { col = start + 1; len = mlen; }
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
