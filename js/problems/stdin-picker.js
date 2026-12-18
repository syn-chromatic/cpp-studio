"use strict";
// The default input picker ( ‹ [ Test 5 · 6 of 14 ] › ) in the Stdin tab.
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
    const c = (t) => `<code style="color:var(--stdin-label-code-text);">${t}</code>`;
    // short label; the full explanation is the hover tooltip
    return isFile
        ? `<span title="Your program reads in.txt; its out.txt is shown in Output">Input (${c("in.txt")})</span>`
        : `<span title="This text is passed to std::cin">Input (${c("std::cin")})</span>`;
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
        <button type="button" class="sp-arrow" data-step="-1" aria-label="Previous input">${ICONS.chevLeft}</button>
        <span class="sp-pick"><span class="sp-show" aria-hidden="true"></span><svg class="sp-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6l6 -6"/></svg>
            <select class="sp-select" aria-label="Default input">${presetList.map((it, i) => `<option value="${i}">${escapeHtml(it.label)}</option>`).join("")}
            <option value="none">No input</option><option value="custom" hidden>Custom</option></select></span>
        <button type="button" class="sp-arrow" data-step="1" aria-label="Next input">${ICONS.chevRight}</button>`;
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
