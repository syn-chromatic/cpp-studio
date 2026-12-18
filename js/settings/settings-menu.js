"use strict";
// The settings gear menu.
// ---- settings dropdown (gear next to Backup) ----
const SETTING_ROWS = [
    { k: "fontSize", label: "Font size", opts: [["s", "S"], ["m", "M"], ["l", "L"]], help: "Size of the code in the editor." },
    { k: "tabSize", label: "Tab size", opts: [[2, "2"], [4, "4"]], help: "How many spaces one indent level uses. Tab, Enter and Backspace all follow it." },
    { k: "autoClose", label: "Auto-close brackets", help: "Typing ( [ { or a quote adds the closing one. Typing the closing one yourself just steps over it, and Enter between { } opens an indented line." },
    { k: "smartBackspace", label: "Smart backspace", help: "In the spaces at the start of a line, Backspace removes a whole indent level instead of one space. Anywhere else it deletes one character as usual." },
    { k: "suggestions", label: "Suggestions", help: "Shows matching functions, variables and snippets while you type. Ctrl+Space still opens the list when this is off." },
    { k: "liveErrors", label: "Check errors as I type", help: "Underlines mistakes a moment after you stop typing. When off, errors only show when you press Run." },
    { k: "bracketColors", label: "Bracket colours", help: "Colours matching ( ) [ ] { } by how deeply they are nested, so you can see which ones belong together." },
    { k: "autoload", label: "Load compiler on start", help: "Starts loading the compiler as soon as the page opens, so Run is ready sooner. When off, it loads the first time you press Run. On phones it only loads by itself after the first successful load." }
];
function applySettings() {
    document.body.classList.toggle("fs-s", settings.fontSize === "s");
    document.body.classList.toggle("fs-l", settings.fontSize === "l");
    document.body.classList.toggle("no-brcolors", !settings.bracketColors);
    if (!settings.liveErrors) { clearTimeout(checkTimer); diagnostics = []; checkState = "off"; syncDiagnosticsUI(); }
    renderEditor();
}
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {} }
const THEME_HELP = "Colours of the whole site. Every theme file in the site's themes folder shows up here; to make a new one, copy a theme file, change its colours and its --theme-name.";
function initSettings() {
    syncSavedTheme();
    const btn = document.getElementById("settingsBtn");
    if (!btn) return;
    const menu = document.createElement("div");
    menu.className = "st-menu hidden";
    menu.setAttribute("role", "dialog"); menu.setAttribute("aria-label", "Settings");
    document.body.appendChild(menu);
    let themeOpen = false;
    const themeRow = () => {
        const cur = (themeList || []).find((t) => t.file === (settings.theme || "midnight.css"))
            || { name: settings.themeName || "Midnight", swatches: settings.themeSwatches || [] };
        const chev = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6l6 -6"/></svg>`;
        let html = `<div class="st-row"><span class="st-name">Theme</span><span class="st-fill"></span>`
            + `<button type="button" class="st-theme-btn${themeOpen ? " open" : ""}" aria-haspopup="listbox" aria-expanded="${themeOpen}">${themeChipsHtml(cur.swatches)}<span class="tn">${escapeHtml(cur.name)}</span>${chev}</button>`
            + `<button type="button" class="st-q" data-help="theme" aria-label="What does Theme do?">?</button></div>`
            + `<div class="st-help hidden" data-for="theme">${escapeHtml(THEME_HELP)}</div>`;
        if (themeOpen) {
            html += `<div class="st-theme-list" role="listbox" aria-label="Theme">` + (themeList
                ? themeList.map((t) => `<button type="button" class="st-theme-item${t.file === (settings.theme || "midnight.css") ? " on" : ""}" role="option" aria-selected="${t.file === (settings.theme || "midnight.css")}" data-file="${escapeHtml(t.file)}">${themeChipsHtml(t.swatches)}<span class="tn">${escapeHtml(t.name)}</span>${t.file === (settings.theme || "midnight.css") ? `<span class="ck">&#10003;</span>` : ""}</button>`).join("")
                : `<div class="st-theme-loading">Loading themes…</div>`) + `</div>`;
        }
        return html + `<div class="st-sep"></div>`;
    };
    const draw = () => {
        menu.innerHTML = `<div class="st-title">Settings</div>` + themeRow() + SETTING_ROWS.map((r) => {
            const ctl = r.opts
                ? `<span class="st-seg">${r.opts.map(([v, t]) => `<button type="button" data-k="${r.k}" data-v="${v}" class="${String(settings[r.k]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</span>`
                : `<button type="button" class="st-tg${settings[r.k] ? " on" : ""}" data-k="${r.k}" role="switch" aria-checked="${!!settings[r.k]}" aria-label="${escapeHtml(r.label)}"></button>`;
            return `<div class="st-row"><span class="st-name">${escapeHtml(r.label)}</span><span class="st-fill"></span>${ctl}<button type="button" class="st-q" data-help="${r.k}" aria-label="What does ${escapeHtml(r.label)} do?">?</button></div><div class="st-help hidden" data-for="${r.k}">${escapeHtml(r.help)}</div>`;
        }).join("");
    };
    const place = () => {
        const r = btn.getBoundingClientRect();
        menu.style.top = (r.bottom + 6) + "px";
        menu.style.left = Math.max(6, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 6)) + "px";
    };
    const close = () => { menu.classList.add("hidden"); btn.classList.remove("open"); themeOpen = false; };
    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!menu.classList.contains("hidden")) { close(); return; }
        draw(); menu.classList.remove("hidden"); btn.classList.add("open"); place();
        if (!themeList) loadThemeList().then(() => { if (!menu.classList.contains("hidden")) redraw(); });
    });
    // redraw, keeping an open help text open
    const redraw = () => {
        const openHelp = menu.querySelector(".st-help:not(.hidden)");
        const keep = openHelp ? openHelp.dataset.for : null;
        draw();
        if (keep) { menu.querySelector(`.st-help[data-for="${keep}"]`).classList.remove("hidden"); menu.querySelector(`[data-help="${keep}"]`).classList.add("on"); }
    };
    menu.addEventListener("click", (e) => {
        if (e.target.closest(".st-theme-btn")) {
            themeOpen = !themeOpen;
            redraw();
            if (themeOpen && !themeList) loadThemeList().then(() => { if (!menu.classList.contains("hidden")) redraw(); });
            return;
        }
        const item = e.target.closest(".st-theme-item");
        if (item) {
            const t = (themeList || []).find((x) => x.file === item.dataset.file);
            if (t) applyTheme(t);
            themeOpen = false;
            redraw();
            return;
        }
        const q = e.target.closest("[data-help]");
        if (q) {
            const h = menu.querySelector(`.st-help[data-for="${q.dataset.help}"]`);
            const show = h.classList.contains("hidden");
            menu.querySelectorAll(".st-help").forEach((x) => x.classList.add("hidden"));
            menu.querySelectorAll(".st-q").forEach((x) => x.classList.remove("on"));
            if (show) { h.classList.remove("hidden"); q.classList.add("on"); }
            return;
        }
        const c = e.target.closest("[data-k]");
        if (!c) return;
        const k = c.dataset.k;
        if (c.dataset.v !== undefined) settings[k] = k === "tabSize" ? Number(c.dataset.v) : c.dataset.v;
        else settings[k] = !settings[k];
        saveSettings();
        redraw();
        applySettings();
        if (k === "liveErrors" && settings.liveErrors) scheduleCheck(100);
    });
    document.addEventListener("pointerdown", (e) => { if (!menu.classList.contains("hidden") && !menu.contains(e.target) && !btn.contains(e.target)) close(); }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.classList.contains("hidden")) close(); });
    window.addEventListener("resize", () => { if (!menu.classList.contains("hidden")) place(); });
}
