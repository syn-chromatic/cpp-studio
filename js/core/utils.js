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
    container.appendChild(node);
    setTimeout(() => {
        node.style.opacity = "0";
        node.style.transition = "opacity 0.25s";
        setTimeout(() => node.remove(), 260);
    }, 2600);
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
