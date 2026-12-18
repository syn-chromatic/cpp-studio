"use strict";
// Suggestions: snippets plus Clang's own completions, grouped and placed at the caret.
function openAutocomplete(force = false) {
    if (!force && !settings.suggestions) { el.intellisensePopup.classList.add("hidden"); return; }
    const pos = el.codeTextarea.selectionStart;
    const before = el.codeTextarea.value.slice(0, pos);
    const lineText = before.split("\n").pop() || "";

    let matches = [];
    let replaceLen = 0;

    if (/^\s*#include\s*<([^>]*)$/.test(lineText)) {
        const q = lineText.match(/<([^>]*)$/)[1].toLowerCase();
        replaceLen = q.length;
        matches = HEADERS_LIST
            .filter(([h, y]) => y <= cppStdYear() && h.startsWith(q))
            .map(([h]) => ({ label: `<${h}>`, insert: `${h}>`, back: 0, detail: "Header" }));
    } else {
        // real completion from the compiler: members after "." "->" "::", and every visible name otherwise
        const word = (/([A-Za-z_]\w*)$/.exec(lineText) || ["", ""])[1];
        const head = lineText.slice(0, lineText.length - word.length);
        const member = /(\.|->|::)\s*$/.test(head) && !/\d\.\s*$/.test(head);
        if (/\/\/|^\s*#/.test(head) || insideString(head)) { el.intellisensePopup.classList.add("hidden"); return; }
        if (member) {
            semanticSuggest(pos, word, true, []);
            return;
        }
        const tok = lineText.match(/([a-zA-Z_:]+)$/);
        const q = tok ? tok[1].toLowerCase() : "";
        if (!force && q.length < 2) {
            el.intellisensePopup.classList.add("hidden");
            return;
        }
        replaceLen = q.length;
        matches = INTELLISENSE_ITEMS.filter(item => (item.std || 0) <= cppStdYear() && (!q || item.label.toLowerCase().includes(q))).map((m) => ({ ...m, replaceLen }));
        if (word.length >= 1 && !/::/.test(q)) { semanticSuggest(pos, word, false, matches); return; }
    }

    if (matches.length === 0) {
        el.intellisensePopup.classList.add("hidden");
        return;
    }

    suggestSections = null;
    suggestItems = groupSuggestions(matches.map(m => ({ ...m, replaceLen })));
    suggestIdx = 0;

    showSuggest(pos);
}

function insideString(head) {
    let inS = false, q = "";
    for (let i = 0; i < head.length; i++) {
        const c = head[i];
        if (inS) { if (c === "\\") i++; else if (c === q) inS = false; }
        else if (c === '"' || c === "'") { inS = true; q = c; }
    }
    return inS;
}

// ---- semantic completion: clang's own -code-completion-at, so it knows every type and function,
// including your other Studio files (#include "helper.cpp") ----
let semCache = { key: "", items: null }, semTimer = 0, semPendingKey = "";
// Which class a member comes from: "" for the object's own class, else the parent class ("istream").
const ownerName = (q) => q.replace(/::$/, "").replace(/^std::(?:__\w+::)?/, "");
// the class a completion line belongs to ("" = the object's own class)
function lineOwner(ann, raw, name) {
    if (!/\bInBase\b/.test(ann)) return "";
    let m = /^(?:\[#(.*?)#\])?\[#([\w:<>, ]*?)::#\]/.exec(raw);
    if (m) {
        // an enum constant is written with its enum ("seekdir::beg"); its class is in its type ("std::ios_base::seekdir")
        const ret = m[1] || "", q = m[2];
        if (/^\w+$/.test(q) && new RegExp("::" + q + "$").test(ret)) return ownerName(ret.slice(0, -q.length - 2));
        return ownerName(q);
    }
    m = new RegExp("^(?:\\[#.*?#\\])?((?:[\\w<>, ]+::)+)~?" + name.replace(/\W/g, "") + "\\b").exec(raw); // hidden ones: "ios_base::good()"
    return m ? ownerName(m[1]) : null;
}
function parseCompletions(out) {
    const seen = new Map();
    const chains = new Map(); // name -> classes that have it, in Clang's order (nearest first)
    out.split("\n").forEach((line) => {
        // "name (InBase) : pattern" marks members inherited from a base class (fin.get comes from istream);
        // "Hidden" ones are shadowed by another member, "Inaccessible" ones are private or protected: both skipped
        const m = /^COMPLETION: (\S+)(?: \(([^)]*)\))?(?: : (.*))?$/.exec(line);
        if (!m) return;
        const ann = m[2] || "", raw = m[3] || "", from = lineOwner(ann, raw, m[1]);
        if (from !== null) { const c = chains.get(m[1]) || []; if (c[c.length - 1] !== from) c.push(from); chains.set(m[1], c); }
        if (/\b(?:Hidden|Inaccessible)\b/.test(ann) || from === null) return;
        const name = m[1], pat = raw.replace(/^(\[#.*?#\])\[#[\w:<>, ]*::#\]/, "$1").replace(/^\[#[\w:<>, ]*::#\](?=\w)/, "");
        if (name === "Pattern" || /^(_|operator\b|~)/.test(name) || name.startsWith("operator")) return;
        const ret = (/^\[#(.*?)#\]/.exec(pat) || [, ""])[1];
        const isFn = /\(/.test(pat.replace(/^\[#.*?#\]/, "")) && !/::$/.test(pat);
        const isScope = /::$/.test(pat);
        const args = isFn ? (/\((.*)\)/.exec(pat.replace(/\[#[^#]*#\]/g, "")) || [, ""])[1].replace(/<#|#>|\{#|#\}/g, "").replace(/\b__(\w)/g, "$1") : "";
        let detail = isScope ? "namespace / class" : isFn ? `${ret ? ret.replace(/std::__\w+::/g, "std::") + " " : ""}${name}(${args})` : (ret ? ret.replace(/std::__\w+::/g, "std::") : "");
        const prev = seen.get(name);
        if (prev) { prev.over = (prev.over || 0) + 1; return; }
        const kind = isFn ? "fn" : isScope || (!ret && !/^\[#/.test(pat)) ? "type" : "var";
        seen.set(name, { label: name, detail, insert: isFn ? name + "()" : isScope ? name + "::" : name, back: isFn && args.trim() ? 1 : 0, kind, sem: true, from });
    });
    const items = [...seen.values()].map((it) => (it.over ? Object.assign(it, { detail: it.detail + `  (+${it.over} overload${it.over > 1 ? "s" : ""})` }) : it));
    // parent classes, nearest first: when several classes have a member with the same name, Clang lists
    // them nearest first (swap: ifstream, istream, ios, ios_base), so each such list orders its neighbours
    const classes = [...new Set(items.map((it) => it.from).filter(Boolean))];
    if (classes.length) {
        const nearer = new Map(classes.map((c) => [c, new Set()]));  // c -> classes it is nearer than
        for (const chain of chains.values())
            for (let k = 0; k + 1 < chain.length; k++) if (chain[k] && nearer.has(chain[k])) nearer.get(chain[k]).add(chain[k + 1]);
        const size = (c) => items.filter((it) => it.from === c).length;
        const order = [], left = new Set(classes);
        while (left.size) {
            // a class nothing remaining is nearer than
            const free = [...left].filter((c) => ![...left].some((o) => o !== c && nearer.get(o).has(c)));
            const pick = (free.length ? free : [...left]).sort((a, b) => size(b) - size(a))[0];
            order.push(pick); left.delete(pick);
        }
        items.classOrder = order;
    }
    return items;
}
function semanticSuggest(pos, word, member, snippetItems) {
    const code = el.codeTextarea.value, start = pos - word.length;
    const key = cppStd() + "\u0000" + activeFile + "\u0000" + start + "\u0000" + code.slice(0, start) + "\u0000" + code.slice(pos);
    const show = (items, loading) => {
        if (el.codeTextarea.selectionStart !== pos) return;
        const w = word.toLowerCase();
        const dotted = member && /(\.|->)\s*[A-Za-z_]*$/.test(el.codeTextarea.value.slice(0, pos));
        const pool = dotted ? (items || []).filter((it) => !/::$/.test(it.insert)) : (items || []);
        let sem = pool.filter((it) => it.label.toLowerCase().startsWith(w));
        if (w) sem = sem.concat(pool.filter((it) => !it.label.toLowerCase().startsWith(w) && it.label.toLowerCase().includes(w)));
        if (!member && w.length < 2) sem = [];
        const merged = snippetItems.concat(sem.slice(0, 80).map((it) => ({ ...it, replaceLen: word.length })));
        if (loading) merged.push({ label: "Loading suggestions…", detail: "", insert: "", replaceLen: 0, inert: true });
        if (!merged.length) { el.intellisensePopup.classList.add("hidden"); return; }
        suggestSections = dotted && items && items.classOrder ? { order: items.classOrder, own: items.ownLabel || "" } : null;
        if (suggestSections && !items.ownLabel) fetchOwnLabel(items, code, start);
        suggestItems = groupSuggestions(merged); suggestIdx = 0; showSuggest(pos);
    };
    if (semCache.key === key && semCache.items) { show(semCache.items, false); return; }
    if (toolchain.state !== "ready") { show(null, false); return; }
    if (!member && word.length < 2) { show(null, false); return; }
    show(null, true);
    if (semPendingKey === key) return; // same spot already being completed
    clearTimeout(semTimer);
    semTimer = setTimeout(async () => {
        semPendingKey = key;
        const rows = code.slice(0, start).split("\n");
        const line = rows.length, col = new TextEncoder().encode(rows[rows.length - 1]).length + 1;
        const res = await compileRequest("complete", activeFile, code, { line, col });
        if (semPendingKey === key) semPendingKey = "";
        if (!res || !res.ok) return;
        const items = parseCompletions(res.stdout || "");
        semCache = { key, items };
        // refresh against whatever has been typed since (now served from the cache)
        if (document.activeElement === el.codeTextarea) openAutocomplete(false);
    }, member ? 60 : 160);
}

// Names the first section after the object's type ("ifstream"): one more completion request, at the
// start of the object's name, read like the hover does. The worker drops a waiting request when a newer
// one comes in (the next suggestion, a hover), so this asks again each time the list shows without it.
function fetchOwnLabel(items, code, start) {
    const obj = /(\w+)\s*(?:\.|->)\s*$/.exec(code.slice(0, start));
    if (!obj || items.labelBusy || typeof variableTypeOf !== "function") return;
    items.labelBusy = true;
    const at = start - obj[0].length, rows = code.slice(0, at).split("\n");
    compileRequest("complete", activeFile, code, { line: rows.length, col: new TextEncoder().encode(rows[rows.length - 1]).length + 1 }).then((r) => {
        items.labelBusy = false;
        const label = r && r.ok ? variableTypeOf(r.stdout || "", obj[1]).replace(/^std::/, "") : "";
        if (!label) {
            // dropped or still busy (e.g. the compiler's one-time header build): try again while the list is open
            if ((r && r.cancelled) && (items.labelTries = (items.labelTries || 0) + 1) < 6 && semCache.items === items && !el.intellisensePopup.classList.contains("hidden"))
                setTimeout(() => fetchOwnLabel(items, code, start), 400);
            return;
        }
        items.ownLabel = label;
        // redraw only the headings, so a highlighted row stays highlighted
        if (semCache.items === items && suggestSections && !el.intellisensePopup.classList.contains("hidden")) { suggestSections.own = label; renderAutocompleteList(); }
    });
}

// Put the suggestion list right under the word being typed (or above it when there's no room below)
let sgCharW = 0;
function placeSuggest(pos) {
    const pop = el.intellisensePopup;
    const before = el.codeTextarea.value.slice(0, pos);
    const rows = before.split("\n");
    const cs = getComputedStyle(el.codeTextarea);
    const tab = parseInt(cs.tabSize, 10) || 4;
    let col = 0; // columns as drawn: a tab reaches the next tab stop
    for (const ch of rows[rows.length - 1]) col += ch === "\t" ? tab - (col % tab) : 1;
    const ln = rows.length;
    sgCharW = getCharWidth();
    const lh = parseFloat(cs.lineHeight) || 22;
    const ta = el.codeTextarea.getBoundingClientRect(), par = (pop.offsetParent || pop.parentElement).getBoundingClientRect();
    const sc = el.codeScroller.getBoundingClientRect();
    const caretTop = ta.top - par.top + (parseFloat(cs.paddingTop) || 0) + (ln - 1) * lh;
    const caretLeft = ta.left - par.left + (parseFloat(cs.paddingLeft) || 0) + col * sgCharW;
    const visTop = sc.top - par.top, visBottom = sc.bottom - par.top;
    const ph = pop.offsetHeight, pw = pop.offsetWidth;
    const below = caretTop + lh + 2;
    const top = below + ph <= visBottom || caretTop - ph - 2 < visTop ? below : caretTop - ph - 2;
    pop.style.top = Math.round(top) + "px";
    pop.style.left = Math.round(Math.max(4, Math.min(caretLeft - 6, par.width - pw - 4))) + "px";
}
function showSuggest(pos) {
    renderAutocompleteList();
    el.intellisensePopup.classList.remove("hidden");
    placeSuggest(pos);
}


const IS_GROUPS = [["snip", "Snippets", "&lt;&gt;"], ["fn", "Functions", "&#402;"], ["var", "Variables", "x"], ["type", "Types and namespaces", "T"], ["hdr", "Headers", "#"]];
const kindOf = (it) => it.inert ? "" : it.kind || (/^<.*>$/.test(it.label) ? "hdr" : "snip");
// group the list (Snippets, Functions, Variables, Types) keeping each group's order
// After "obj." the list is split by the class each member comes from (its own class first, then
// each parent class, nearest first); otherwise by kind.
let suggestSections = null; // { order: ["istream", "ios", ...], own: "ifstream" } or null
const sectionRank = (it) => (it.from === undefined ? -1 : it.from === "" ? 0 : 1 + suggestSections.order.indexOf(it.from));
function groupSuggestions(list) {
    const order = IS_GROUPS.map((g) => g[0]);
    const rank = (it) => { const r = order.indexOf(kindOf(it)); return r < 0 ? 99 : r; };
    const sec = suggestSections ? sectionRank : () => 0;
    return list.map((it, i) => [it, i]).sort((a, b) => (sec(a[0]) - sec(b[0])) || (rank(a[0]) - rank(b[0])) || a[1] - b[1]).map((x) => x[0]);
}
function renderAutocompleteList() {
    let html = "", lastKind = null;
    const groups = new Set(suggestItems.map(kindOf));
    suggestItems.forEach((item, i) => {
        const k = kindOf(item);
        const g = IS_GROUPS.find((x) => x[0] === k);
        if (suggestSections && !item.inert) {
            const sr = sectionRank(item);
            if (sr !== lastKind) {
                if (item.from) html += `<div class="is-sec">from <code>${escapeHtml(item.from)}</code></div>`;
                else if (item.from === "" && suggestSections.own) html += `<div class="is-sec"><code>${escapeHtml(suggestSections.own)}</code></div>`;
            }
            lastKind = sr;
        } else {
            if (k !== lastKind && g && groups.size > 1) html += `<div class="is-sec">${g[1]}</div>`;
            lastKind = k;
        }
        if (item.inert) { html += `<div class="is-loading"><span class="is-spin"></span>${escapeHtml(item.label)}</div>`; return; }
        html += `<button type="button" class="intellisense-item k-${k || "none"} ${i === suggestIdx ? "selected" : ""}" data-idx="${i}">
            <span class="is-left">${g ? `<span class="is-ic">${g[2]}</span>` : ""}<span class="intellisense-label">${escapeHtml(item.label)}</span></span>
            <span class="intellisense-detail">${escapeHtml(item.detail)}</span>
        </button>`;
    });
    el.intellisensePopup.innerHTML = html;

    // keep the highlighted item visible (scroll only the popup, never the page)
    const pop = el.intellisensePopup, sel = pop.querySelector(".intellisense-item.selected");
    if (sel) {
        // the first item of a section brings its heading into view too
        const head = sel.previousElementSibling && sel.previousElementSibling.classList.contains("is-sec") ? sel.previousElementSibling : null;
        const top = head ? head.offsetTop : sel.offsetTop, bottom = sel.offsetTop + sel.offsetHeight;
        if (top < pop.scrollTop) pop.scrollTop = top;
        else if (bottom > pop.scrollTop + pop.clientHeight) pop.scrollTop = bottom - pop.clientHeight;
    }

    wireSuggestPopup();
}

// Mouse/pen: choose on press (keeps the editor focused). Touch: choose only on a tap (finger lifted
// without moving), so dragging to scroll the list never picks the item the drag started on.
let suggestWired = false;
function wireSuggestPopup() {
    if (suggestWired) return;
    suggestWired = true;
    const pop = el.intellisensePopup;
    const itemAt = (t) => t && t.closest && t.closest(".intellisense-item");
    pop.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "touch") return;
        const it = itemAt(e.target);
        if (!it) return;
        e.preventDefault();
        applyAutocomplete(parseInt(it.dataset.idx, 10));
    });
    let start = null;
    pop.addEventListener("touchstart", (e) => {
        const t = e.touches[0];
        start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, scroll: pop.scrollTop, moved: false } : null;
    }, { passive: true });
    pop.addEventListener("touchmove", (e) => {
        if (!start) return;
        const t = e.touches[0];
        if (Math.abs(t.clientX - start.x) > 8 || Math.abs(t.clientY - start.y) > 8) start.moved = true;
    }, { passive: true });
    pop.addEventListener("touchend", (e) => {
        const s = start;
        start = null;
        if (!s || s.moved || Math.abs(pop.scrollTop - s.scroll) > 2) return;
        const it = itemAt(e.target);
        if (!it) return;
        e.preventDefault(); // a tap: no mouse events afterwards, so the editor keeps focus (keyboard stays open)
        applyAutocomplete(parseInt(it.dataset.idx, 10));
    });
    pop.addEventListener("touchcancel", () => { start = null; });
}

function applyAutocomplete(idx) {
    const item = suggestItems[idx];
    if (!item || item.inert) return;
    const pos = el.codeTextarea.selectionStart;
    const start = pos - item.replaceLen;
    const val = el.codeTextarea.value;
    el.codeTextarea.value = val.slice(0, start) + item.insert + val.slice(pos);
    const nextCursor = start + item.insert.length - (item.back || 0);
    el.codeTextarea.setSelectionRange(nextCursor, nextCursor);
    el.intellisensePopup.classList.add("hidden");
    handleCodeInput();
}
