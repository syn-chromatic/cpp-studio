"use strict";
// Constants, shared app state, the el.* element map and the Studio files restored from storage.
// =================================================================
// 2. STATE & DOM REFERENCES
// =================================================================
const CLANG_VERSION = "22.0.0-git20695-13";
// Optional: self-host the toolchain by setting window.CPP17_STUDIO_CLANG_BASE (URL ending in "/") before this script runs
const CLANG_BASE = window.CPP17_STUDIO_CLANG_BASE || ("https://cdn.jsdelivr.net/npm/@yowasp/clang@" + CLANG_VERSION + "/gen/");
const CLANG_TOTAL_BYTES = 104146055; // llvm.core*.wasm + sysroot tar for this pinned version
const OUTPUT_LIMIT_CHARS = 2000000;
const LOAD_FLAG = "cpp17studio.loadInProgress";
// Phones: once the compiler has loaded successfully after the warning, stop asking and load it automatically
const MOBILE_OK = "cppstudio.mobileLoadOk";
const mobileOk = () => { try { return localStorage.getItem(MOBILE_OK) === "1"; } catch (_) { return false; } };
const mobileOkSet = (on) => { try { if (on) localStorage.setItem(MOBILE_OK, "1"); else localStorage.removeItem(MOBILE_OK); } catch (_) {} };

const IS_TOUCH = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
    (IS_TOUCH && Math.min(screen.width, screen.height) < 700);

let activeFile = "main.cpp";
try {
    const st = JSON.parse(localStorage.getItem(STUDIO_KEY) || "null");
    if (st && st.files && typeof st.files === "object") {
        const names = Object.keys(st.files).filter((k) => typeof st.files[k] === "string");
        if (names.length) {
            delete projectBuffers["main.cpp"];
            names.forEach((k) => { projectBuffers[k] = st.files[k]; });
            activeFile = projectBuffers[st.active] !== undefined ? st.active : names[0];
            window.__studioLoaded = Object.assign({}, projectBuffers);
        }
    }
} catch (_) {}
let codeHist = null, stdinHist = null;
let diagnostics = [];            // real Clang diagnostics for the current code
let diagnosticsLineCount = 0;
let checkState = "off";          // off | checking | done | failed
let phase = "idle";              // idle | loading | compiling | running | waiting
let lastCompiledWasm = null;
let cachedBuild = null;
let interactiveSession = null;   // {lines: [], eof: false} while the Stdin tab is empty
let session = null;              // the currently running program
let suggestItems = [];
let suggestIdx = 0;

const $ = (id) => document.getElementById(id);
const el = {};
[
    "codeTextarea", "highlightLayer", "diagLayer", "gutter", "codeScroller", "intellisensePopup",
    "activeTabTitle", "modifiedDot", "cursorPos", "preloadBtn", "formatBtn",
    "downloadWasmBtn", "compileBtn", "stopBtn", "runBtn", "copyBtn", "resetBtn", "toolchainDot",
    "toolchainLabel", "headerPctBadge", "topProgressTrack", "topProgressFill", "hudStageText",
    "hudBytesText", "hudSpeedText", "hudPctText", "hudBarFill", "execMetaBar", "execStatusBadge",
    "execBackendBadge", "execWasmSizeBadge", "execCompileTime", "execRunTime", "execExitCode",
    "outputConsole", "problemsList", "problemCountBadge", "stdinInput", "stdinBadge", "statusBar",
    "statusIndicator", "checkStatus", "miniBarFill", "miniPctText", "statusErrCount",
    "statusWarnCount", "sidebarEngineBadge", "noticeStack", "diagTooltip"
].forEach((id) => { el[id] = $(id); });
