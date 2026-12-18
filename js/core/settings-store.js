"use strict";
// User settings (defaults, load, indent unit).
// ---- user settings ----
const SETTINGS_KEY = "cppstudio.settings.v1";
const SETTINGS_DEF = { cppStd: "c++17", buildMode: "release", fontSize: "m", tabSize: 4, autoClose: true, smartBackspace: true, suggestions: true, liveErrors: true, bracketColors: true, autoload: true, shortcuts: true };
const settings = Object.assign({}, SETTINGS_DEF, (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {}; } catch (_) { return {}; } })());
// C++ standards on offer: [clang flag value, name, year]. The default is C++17.
const CPP_STDS = [["c++98", "C++98", 1998], ["c++03", "C++03", 2003], ["c++11", "C++11", 2011], ["c++14", "C++14", 2014],
    ["c++17", "C++17", 2017], ["c++20", "C++20", 2020], ["c++23", "C++23", 2023], ["c++2c", "C++26", 2026]];
const cppStdEntry = () => CPP_STDS.find((s) => s[0] === settings.cppStd) || CPP_STDS[4];
const cppStd = () => cppStdEntry()[0];        // "c++20"  (for -std=)
const cppStdName = () => cppStdEntry()[1];    // "C++20"
const cppStdYear = () => cppStdEntry()[2];    // 2020    (to hide newer things in older standards)
// Build (Run and Tests): how hard the compiler optimizes. Error checking never optimizes.
const BUILD_MODES = [["debug", "Debug", "-O0", "fastest build"], ["normal", "Normal", "-O1", "in between"], ["release", "Release", "-O2", "fastest program"]];
const buildModeEntry = () => BUILD_MODES.find((b) => b[0] === settings.buildMode) || BUILD_MODES[2];
const buildOptFlag = () => buildModeEntry()[2];
const indentUnit = () => " ".repeat(settings.tabSize === 2 ? 2 : 4);
const projectBuffers = { "main.cpp": HELLO };
