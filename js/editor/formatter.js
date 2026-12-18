"use strict";
// The Format button.
// =================================================================
// 6. C++17 CODE FORMATTER
// =================================================================
function formatCode() {
    const lines = el.codeTextarea.value.split("\n");
    let indent = 0;
    const out = [];

    for (const raw of lines) {
        const t = raw.trim();
        if (!t) { out.push(""); continue; }
        if (t.startsWith("}")) indent = Math.max(0, indent - 1);
        out.push("    ".repeat(indent) + t);
        const opens = (t.match(/\{/g) || []).length;
        const closes = (t.match(/\}/g) || []).length;
        if (t.startsWith("}")) {
            indent = Math.max(0, indent + (opens - closes) + 1);
        } else {
            indent = Math.max(0, indent + (opens - closes));
        }
    }

    el.codeTextarea.value = out.join("\n");
    handleCodeInput();
    showToast("Formatted C++17 source code", "info");
}
