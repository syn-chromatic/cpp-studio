"use strict";
// User settings (defaults, load, indent unit).
// ---- user settings ----
const SETTINGS_KEY = "cppstudio.settings.v1";
const SETTINGS_DEF = { fontSize: "m", tabSize: 4, autoClose: true, smartBackspace: true, suggestions: true, liveErrors: true, bracketColors: true, autoload: true };
const settings = Object.assign({}, SETTINGS_DEF, (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {}; } catch (_) { return {}; } })());
const indentUnit = () => " ".repeat(settings.tabSize === 2 ? 2 : 4);
const projectBuffers = { "main.cpp": HELLO };
