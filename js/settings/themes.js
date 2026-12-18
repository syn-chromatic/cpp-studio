"use strict";
// Themes: themes/index.json lists the theme files (one name each, edited by hand).
// Each theme's name and dropdown chips are read from its own "Theme info" block.
// Midnight is always loaded underneath, so a theme can leave out anything it doesn't change.

const THEME_FILE_RX = /^[\w.-]+\.css$/;
const THEME_COLOUR_RX = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/;
let themeFiles = null;       // ["midnight.css", ...] from themes/index.json (null until loaded)
let themeFilesReal = false;  // false when index.json couldn't be loaded (then only Midnight is offered)
let themeList = null;        // [{file, name, kind, swatches}] read from the theme files
let themeFilesLoading = null, themeListLoading = null;

function loadThemeFiles() {
    if (!themeFilesLoading) {
        themeFilesLoading = fetch("themes/index.json", { cache: "no-cache" })
            .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
            .then((list) => {
                const files = (Array.isArray(list) ? list : []).filter((f) => typeof f === "string" && THEME_FILE_RX.test(f));
                if (!files.includes("midnight.css")) files.unshift("midnight.css");
                themeFilesReal = true;
                return (themeFiles = files);
            })
            .catch(() => { themeFilesReal = false; return (themeFiles = ["midnight.css"]); });
    }
    return themeFilesLoading;
}

// variables of a theme file's first :root block, without comments
function themeVars(css) {
    const i = css.indexOf(":root");
    if (i < 0) return {};
    let body = css.slice(css.indexOf("{", i) + 1);
    let depth = 1, end = body.length;
    for (let k = 0; k < body.length; k++) {
        if (body[k] === "{") depth++;
        else if (body[k] === "}" && --depth === 0) { end = k; break; }
    }
    body = body.slice(0, end).replace(/\/\*[\s\S]*?\*\//g, "");
    const vars = {};
    for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
    return vars;
}
function resolveVar(vars, base, value, depth = 0) {
    const m = /^var\((--[\w-]+)\)$/.exec((value || "").trim());
    if (!m || depth > 20) return (value || "").trim();
    const next = m[1] in vars ? vars[m[1]] : base[m[1]];
    return next === undefined ? "" : resolveVar(vars, base, next, depth + 1);
}
function readTheme(file, css, base) {
    const v = themeVars(css);
    const get = (k, fallback) => resolveVar(v, base, v[k] !== undefined ? v[k] : fallback);
    const name = get("--theme-name", "").replace(/^["']|["']$/g, "")
        || file.replace(/\.css$/, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const kind = get("--theme-kind", "dark") === "light" ? "light" : "dark";
    const swatches = [get("--theme-swatch-panels", "var(--bg-sidebar)"), get("--theme-swatch-editor", "var(--bg-editor)"),
        get("--theme-swatch-accent", "var(--accent-orange)")].filter((c) => THEME_COLOUR_RX.test(c));
    return { file, name, kind, swatches };
}

// Read every listed theme (only when the Theme dropdown needs names and chips)
function loadThemeList() {
    if (!themeListLoading) {
        themeListLoading = loadThemeFiles().then((files) =>
            Promise.all(files.map((f) => fetch("themes/" + f).then((r) => (r.ok ? r.text() : null)).catch(() => null)))
                .then((texts) => {
                    const base = themeVars(texts[files.indexOf("midnight.css")] || "");
                    themeList = files.map((f, i) => (texts[i] === null ? null : readTheme(f, texts[i], base))).filter(Boolean);
                    if (!themeList.length) themeList = [{ file: "midnight.css", name: "Midnight", kind: "dark", swatches: [] }];
                    return themeList;
                }));
    }
    return themeListLoading;
}

function themeChipsHtml(swatches) {
    const ok = (swatches || []).filter((c) => typeof c === "string" && THEME_COLOUR_RX.test(c));
    return `<span class="theme-chips" aria-hidden="true">${ok.map((c) => `<b style="background:${c}"></b>`).join("")}</span>`;
}

// Switch the theme stylesheet (no reload) and remember the choice
function applyTheme(t) {
    const link = document.getElementById("themeCss");
    if (!link) return;
    if (!link.dataset.default) link.dataset.default = link.getAttribute("href");
    const href = t.file === "midnight.css" ? link.dataset.default : "themes/" + t.file;
    if (link.getAttribute("href") !== href) link.setAttribute("href", href);
    document.documentElement.setAttribute("data-theme-kind", t.kind || "dark");
    Object.assign(settings, { theme: t.file, themeHref: "themes/" + t.file, themeName: t.name, themeKind: t.kind || "dark", themeSwatches: t.swatches || [] });
    saveSettings();
}

// At start: if the saved theme was removed from the list, go back to Midnight
function syncSavedTheme() {
    if (!settings.theme || settings.theme === "midnight.css") return;
    loadThemeFiles().then((files) => {
        if (themeFilesReal && !files.includes(settings.theme)) applyTheme({ file: "midnight.css", name: "Midnight", kind: "dark", swatches: [] });
    });
}
