"use strict";
// Small helpers: escaping, sizes, toasts, panel switching, the progress bar.
// =================================================================
// 3. UTILITY HELPERS
// =================================================================
function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}

function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    const node = document.createElement("div");
    node.className = "toast " + type;
    node.textContent = message;
    node.title = "Tap to close";
    container.appendChild(node);
    let gone = false;
    const close = (fast) => {
        if (gone) return;
        gone = true;
        node.style.transition = `opacity ${fast ? 0.12 : 0.25}s`;
        node.style.opacity = "0";
        setTimeout(() => node.remove(), fast ? 130 : 260);
    };
    node.addEventListener("click", () => close(true)); // tap or click closes it early
    setTimeout(() => close(false), 2600);
}

function switchPanel(panelName) {
    document.querySelectorAll(".panel-tab").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.panel === panelName);
    });
    document.getElementById("panelOutput").classList.toggle("hidden", panelName !== "output");
    document.getElementById("panelBuild").classList.toggle("hidden", panelName !== "build");
    document.getElementById("panelProblems").classList.toggle("hidden", panelName !== "problems");
    document.getElementById("panelStdin").classList.toggle("hidden", panelName !== "stdin");
    const pt = document.getElementById("panelTests"); if (pt) pt.classList.toggle("hidden", panelName !== "tests");
    const tl = document.querySelector(".panel-tab-list"), at = document.querySelector(".panel-tab.active"); if (tl && at && tl.scrollWidth > tl.clientWidth) tl.scrollLeft = at.offsetLeft - (tl.clientWidth - at.offsetWidth) / 2;
}

function updateProgressUI({ step = 0, percent = 0, text = "", loadedMB = null, totalMB = null, speedMBps = null, state = "active" }) {
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    el.headerPctBadge.textContent = pct + "%";
    el.hudPctText.textContent = pct + "%";
    el.miniPctText.textContent = pct + "%";
    el.topProgressFill.style.width = pct + "%";
    el.hudBarFill.style.width = pct + "%";
    el.miniBarFill.style.width = pct + "%";

    if (pct > 0 && pct < 100) el.topProgressTrack.classList.add("active");
    else setTimeout(() => el.topProgressTrack.classList.remove("active"), 450);

    if (text) el.hudStageText.textContent = text;
    el.hudBytesText.textContent = (loadedMB !== null && totalMB !== null) ? `${loadedMB.toFixed(1)} / ${totalMB.toFixed(1)} MB` : "";
    el.hudSpeedText.textContent = speedMBps !== null ? `${speedMBps.toFixed(1)} MB/s` : "";

    for (let i = 1; i <= 4; i++) {
        const pill = $("step" + i);
        if (!pill) continue;
        pill.classList.remove("active", "done", "error");
        if (step === 0) continue;
        if (state === "error" && i === step) pill.classList.add("error");
        else if (i < step || (i === step && pct === 100 && state === "done")) pill.classList.add("done");
        else if (i === step) pill.classList.add("active");
    }
    syncBuild();
}

// Drawn icons (same on every device; text symbols like ▶ or ← differ per font).
// Sized by CSS (.bi); centred on the label's capital letters (see css/base.css).
const ICON_ATTRS = 'class="bi" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
    left: `<svg ${ICON_ATTRS}><path d="M19 12H5M11 18l-6-6 6-6"/></svg>`,
    right: `<svg ${ICON_ATTRS}><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
    chevLeft: `<svg ${ICON_ATTRS}><path d="M15 6l-6 6 6 6"/></svg>`,
    gear: `<svg ${ICON_ATTRS}><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
    busy: `<svg ${ICON_ATTRS}><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/></svg>`,
    keyboard: `<svg ${ICON_ATTRS}><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9"/></svg>`,
    chevUp: `<svg ${ICON_ATTRS}><path d="M6 15l6-6 6 6"/></svg>`,
    chevDown: `<svg ${ICON_ATTRS}><path d="M6 9l6 6 6-6"/></svg>`,
    plus: `<svg ${ICON_ATTRS}><path d="M12 5v14M5 12h14"/></svg>`,
    chevRight: `<svg ${ICON_ATTRS}><path d="M9 6l6 6-6 6"/></svg>`,
    info: `<svg ${ICON_ATTRS} stroke-width="2"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.4h.01" stroke-width="2.6"/></svg>`,
    close: `<svg ${ICON_ATTRS}><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    fn: `<svg ${ICON_ATTRS} stroke-width="2"><path d="M8 20.5c2.2 0 2.9-1.4 3.4-3.9l2.2-9.2C14.1 5 14.8 3.5 17 3.5"/><path d="M8.5 10.5h7"/></svg>`,
    alertCircle: `<svg ${ICON_ATTRS} stroke-width="2"><circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v5.5"/><path d="M12 16.6h.01" stroke-width="2.6"/></svg>`,
    notes: `<svg ${ICON_ATTRS} stroke-width="2"><rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/></svg>`,
    warn: `<svg ${ICON_ATTRS} stroke-width="2"><path d="M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4"/><path d="M12 17h.01" stroke-width="2.6"/></svg>`
};
// the status bar's left label: a drawn icon + text, kept on one line
function setStatusIndicator(icon, text) {
    el.statusIndicator.innerHTML = ICONS[icon] + `<span>${escapeHtml(text)}</span>`;
}
