"use strict";
// VS Code-style editing: brackets, Enter, Tab, Backspace, comments, moving lines.
// ---- VS Code-style editing helpers (keyboard and phone keyboards alike) ----
const PAIRS = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'" };
function edit(start, end, text, caretA, caretB, ownStep) {
    const ta = el.codeTextarea, v = ta.value;
    if (ownStep && codeHist) { codeHist.check(); codeHist.breakStep(); } // commands get their own undo step
    ta.value = v.slice(0, start) + text + v.slice(end);
    ta.setSelectionRange(caretA, caretB === undefined ? caretA : caretB);
    handleCodeInput();
    if (ownStep && codeHist) codeHist.breakStep();
    updateCursorStatus();
}
const lineStartAt = (v, a) => v.lastIndexOf("\n", a - 1) + 1;
function selectedLines(v, a, b) {
    const start = lineStartAt(v, a);
    const stop = b > a && v[b - 1] === "\n" ? b - 1 : b;
    let end = v.indexOf("\n", stop);
    if (end < 0) end = v.length;
    return { start, end };
}
function shouldOvertype(v, a, c) {
    const ls = lineStartAt(v, a);
    let le = v.indexOf("\n", a); if (le < 0) le = v.length;
    const line = v.slice(ls, le);
    if (c === '"' || c === "'") return (line.split(c).length - 1) % 2 === 0;
    const open = { ")": "(", "]": "[", "}": "{" }[c];
    return line.split(c).length - 1 >= line.split(open).length - 1;
}
function doEnter() {
    const ta = el.codeTextarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
    const cur = v.slice(lineStartAt(v, a), a);
    const indent = (cur.match(/^[ \t]*/) || [""])[0], unit = indentUnit();
    const opens = /[{(\[]\s*$/.test(cur);
    const after = v.slice(b), lead = (after.match(/^[ \t]*/) || [""])[0];
    if (opens && /^[}\])]/.test(after.slice(lead.length))) {
        // {|}  ->  {\n    |\n}
        edit(a, b + lead.length, "\n" + indent + unit + "\n" + indent, a + 1 + indent.length + unit.length);
        return;
    }
    const add = /\{\s*$/.test(cur) ? unit : "";
    edit(a, b, "\n" + indent + add, a + 1 + indent.length + add.length);
}
function indentLines(out) {
    const ta = el.codeTextarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd, unit = indentUnit();
    const { start, end } = selectedLines(v, a, b);
    const lines = v.slice(start, end).split("\n");
    let firstShift = 0, total = 0;
    const changed = lines.map((ln, i) => {
        if (out) {
            const n = Math.min(unit.length, (ln.match(/^ */) || [""])[0].length);
            if (i === 0) firstShift = -n; total -= n; return ln.slice(n);
        }
        if (!ln.trim() && lines.length > 1) return ln;
        if (i === 0) firstShift = unit.length; total += unit.length; return unit + ln;
    });
    edit(start, end, changed.join("\n"), Math.max(start, a + firstShift), Math.max(start, b + total), true);
}
// Comment lines: "toggle" (Ctrl+/: uncomment if every line is commented, else comment),
// "add" (Alt+S: always adds //, like VS Code) or "remove" (Alt+D: takes one // off each line that has it)
function commentLines(mode) {
    const ta = el.codeTextarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
    const { start, end } = selectedLines(v, a, b);
    const lines = v.slice(start, end).split("\n");
    const used = lines.filter((l) => l.trim());
    if (!used.length) return;
    const allCommented = used.every((l) => /^\s*\/\//.test(l));
    const remove = mode === "remove" || (mode === "toggle" && allCommented);
    if (remove && !used.some((l) => /^\s*\/\//.test(l))) return; // nothing to uncomment
    const minIndent = Math.min(...used.map((l) => (l.match(/^ */) || [""])[0].length), 999);
    let delta0 = 0, total = 0;
    const out = lines.map((l, i) => {
        if (!l.trim()) return l;
        if (remove) { const r = l.replace(/^(\s*)\/\/ ?/, "$1"); const d = r.length - l.length; if (i === 0) delta0 = d; total += d; return r; }
        const r = l.slice(0, minIndent) + "// " + l.slice(minIndent); if (i === 0) delta0 = 3; total += 3; return r;
    });
    edit(start, end, out.join("\n"), Math.max(start, a + delta0), Math.max(start, b + total), true);
}
const toggleComment = () => commentLines("toggle");
function moveLines(dir, copy) {
    const ta = el.codeTextarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
    const { start, end } = selectedLines(v, a, b);
    const block = v.slice(start, end);
    if (copy) {
        edit(end, end, "\n" + block, dir > 0 ? a + block.length + 1 : a, dir > 0 ? b + block.length + 1 : b, true);
        return;
    }
    if (dir < 0) {
        if (start === 0) return;
        const ps = lineStartAt(v, start - 1), prev = v.slice(ps, start - 1);
        edit(ps, end, block + "\n" + prev, a - prev.length - 1, b - prev.length - 1, true);
    } else {
        if (end >= v.length) return;
        let ne = v.indexOf("\n", end + 1); if (ne < 0) ne = v.length;
        const next = v.slice(end + 1, ne);
        edit(start, ne, next + "\n" + block, a + next.length + 1, b + next.length + 1, true);
    }
}
// typed characters, Backspace and Enter arrive here on every keyboard, including phone keyboards
function onBeforeInput(e) {
    if (e.isComposing) return;
    const ta = el.codeTextarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd, t = e.inputType;
    if (t === "insertLineBreak" || t === "insertParagraph") { e.preventDefault(); doEnter(); return; }
    if (t === "insertText" && e.data && e.data.length === 1) {
        const c = e.data, next = v[a] || "", prev = v[a - 1] || "";
        if (settings.autoClose) {
            if (a !== b && PAIRS[c]) { e.preventDefault(); edit(a, b, c + v.slice(a, b) + PAIRS[c], a + 1, b + 1); return; }
            if (a === b && /[)\]}"']/.test(c) && next === c && shouldOvertype(v, a, c)) { e.preventDefault(); ta.setSelectionRange(a + 1, a + 1); updateCursorStatus(); return; }
            if (a === b && PAIRS[c]) {
                const quote = c === '"' || c === "'";
                const before = v.slice(lineStartAt(v, a), a);
                const okNext = !next || /[\s)\]};,]/.test(next);
                if (okNext && !(quote && (/\w/.test(prev) || insideString(before))) && !/\/\//.test(before)) {
                    e.preventDefault(); edit(a, a, c + PAIRS[c], a + 1); return;
                }
            }
        }
        if (c === "}" && a === b) {
            const before = v.slice(lineStartAt(v, a), a);
            if (/^ +$/.test(before)) {
                const unit = indentUnit().length, cut = ((before.length - 1) % unit) + 1;
                e.preventDefault(); edit(a - cut, a, "}", a - cut + 1); return;
            }
        }
        return;
    }
    if (t === "deleteContentBackward" && a === b && a > 0) {
        const prev = v[a - 1], next = v[a];
        if (settings.autoClose && PAIRS[prev] && PAIRS[prev] === next) { e.preventDefault(); edit(a - 1, a + 1, "", a - 1); return; }
        if (settings.smartBackspace) {
            const before = v.slice(lineStartAt(v, a), a);
            if (/^ +$/.test(before)) {
                const unit = indentUnit().length, cut = ((before.length - 1) % unit) + 1;
                if (cut > 1) { e.preventDefault(); edit(a - cut, a, "", a - cut); return; }
            }
        }
    }
}
