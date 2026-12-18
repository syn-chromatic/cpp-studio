"use strict";
// Build tab summary, notices, run phase and the live-check status.
// ---- compact Build tab: reads the (hidden) progress HUD + exec meta and draws the summary ----
const BLD_STEPS = ["Download", "Start compiler", "Compile and link", "Run"];
function syncBuild() {
    const T = $("bldTitle");
    if (!T) return;
    const pills = [1, 2, 3, 4].map((i) => $("step" + i));
    const st = (p) => p.classList.contains("error") ? "error" : p.classList.contains("done") ? "done" : p.classList.contains("active") ? "active" : "";
    const states = pills.map(st);
    let raw = (el.hudStageText.textContent || "").trim();
    const pct = parseInt(el.hudPctText.textContent, 10) || 0;
    const metaOn = !el.execMetaBar.classList.contains("hidden");
    let mode = states.includes("error") ? "bad" : states.includes("active") ? "busy" : states.some((x) => x === "done") ? "ok" : "idle";
    if (mode === "busy" && /^Waiting for input/i.test(raw)) mode = "busy";
    const icon = $("bldIcon");
    icon.className = "bld-icon " + mode;
    // title: drop "Stage n/4:" and a trailing "(...)" (the times are shown on the line below)
    let paren = "";
    let title = raw.replace(/^Stage \d\/4:\s*/i, "").replace(/\s*\(([^()]*)\)\s*$/, (m, x) => { paren = x; return ""; });
    if (/^Build & Run Complete/i.test(title)) title = "Ran successfully";
    if (/^Compile only/i.test(title)) title = "Compiled";
    if (/^Compilation failed/i.test(title)) title = "Compile error";
    T.textContent = title;
    const num = (n) => (n.textContent.match(/-?\d+/) || [""])[0];
    let sub = "";
    if (mode === "busy") {
        const bytes = el.hudBytesText.textContent, speed = el.hudSpeedText.textContent;
        const step = states.indexOf("active") + 1;
        sub = bytes ? [bytes, speed, pct + "%"].filter(Boolean).join(" · ") : (step ? `Step ${step} of 4 · ${pct}%` : pct + "%");
    } else if (metaOn) {
        const c = num(el.execCompileTime), r = num(el.execRunTime), x = num(el.execExitCode);
        sub = mode === "bad" && states[2] === "error" ? `Compile ${c} ms` : `Compile ${c} ms | Run ${r} ms | Exit ${x}`;
    } else if (paren) {
        sub = paren.replace(/Compile:\s*(\d+)\s*ms/i, "Compile $1 ms").replace(/Run:\s*(\d+)\s*ms/i, "Run $1 ms").replace(/\s*[•·]\s*/g, " | ");
    }
    $("bldSub").textContent = sub;
    $("bldBar").classList.toggle("hidden", mode !== "busy");
    $("bldBarFill").style.width = pct + "%";
    // details: steps + tags
    const mark = { done: '<b style="color:var(--msg-green-1)">&#10003;</b>', error: '<b style="color:var(--danger-light)">&#10005;</b>', active: '<b style="color:var(--accent-sky)">&#9679;</b>', "": '<b style="color:var(--msg-gray-4)">&#9675;</b>' };
    $("bldSteps").innerHTML = BLD_STEPS.map((n, i) => `<span>${mark[states[i]]}${n}</span>`).join("");
    const tags = [];
    if (metaOn && !el.execWasmSizeBadge.classList.contains("hidden")) tags.push(`<span class="bld-tag" style="color:var(--syntax-variable)">${escapeHtml(el.execWasmSizeBadge.textContent)}</span>`);
    if (states[1] === "done" || metaOn) tags.push(`<span class="bld-tag" style="color:var(--msg-indigo-1)">Clang/LLVM Wasm (wasm32-wasip1)</span>`);
    if (metaOn || states[2] !== "") tags.push(`<span class="bld-tag" style="color:var(--msg-gray-3)">-std=${cppStd()} -O2</span>`);
    $("bldTags").innerHTML = tags.join("");
}

// Banner messages (warnings, stuck detection, errors) with optional action buttons
function showNotice(id, level, html, actions = []) {
    let node = $("notice-" + id);
    if (!node) {
        node = document.createElement("div");
        node.id = "notice-" + id;
        el.noticeStack.appendChild(node);
    }
    node.className = "notice " + level;
    node.innerHTML = "";
    const text = document.createElement("div");
    text.className = "notice-text";
    text.innerHTML = html;
    const bar = document.createElement("div");
    bar.className = "notice-actions";
    actions.concat([{ label: "Dismiss", fn: () => clearNotice(id) }]).forEach((a) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-xs";
        b.textContent = a.label;
        b.addEventListener("click", a.fn);
        bar.appendChild(b);
    });
    node.appendChild(text);
    node.appendChild(bar);
}

function clearNotice(id) {
    const node = $("notice-" + id);
    if (node) node.remove();
}

// Run and Tests turn into red stop buttons (■) while their own work is busy; the other one waits.
// While the compiler downloads both wait (its Stop is in Settings → Compiler).
let testsActive = false;
function setRunButton(b, stop, disabled, what) {
    if (!b) return;
    b.classList.toggle("is-stop", stop);
    b.disabled = stop ? false : disabled;
    b.title = stop ? "Stop " + what : (b.dataset.title || (b.dataset.title = b.title));
    if (!stop && b.dataset.title) b.title = b.dataset.title;
}
function syncRunButtons() {
    const busy = phase === "loading" || phase === "compiling" || phase === "running";
    const runStop = !testsActive && (phase === "compiling" || phase === "running");
    if (!el.runBtn.dataset.title) el.runBtn.dataset.title = el.runBtn.title;
    setRunButton(el.runBtn, runStop, busy || testsActive, "the program");
    const rtb = document.getElementById("runTestsBtn");
    if (rtb && !rtb.dataset.title) rtb.dataset.title = rtb.title;
    setRunButton(rtb, testsActive, busy, "the tests");
}

function setPhase(next) {
    phase = next;
    const busy = next === "loading" || next === "compiling" || next === "running";
    el.compileBtn.disabled = busy;
    syncRunButtons();
    const labels = {
        idle: "⚙ Ready",
        loading: "⟳ Loading compiler...",
        compiling: "⟳ Compiling...",
        running: "⟳ Running...",
        waiting: "⌨ Waiting for input..."
    };
    setStatusIndicator(next === "idle" ? "gear" : next === "waiting" ? "keyboard" : "busy", labels[next].replace(/^\S+\s/, ""));
    if (next !== "compiling" && typeof ensureChecked === "function") setTimeout(ensureChecked, 0);
    const actTab = document.querySelector(".panel-tab.active");
    const ap = actTab ? actTab.dataset.panel : "output";
    if ((next === "loading" || next === "compiling") && ap === "output") switchPanel("build");
    else if ((next === "running" || next === "waiting" || next === "idle") && ap === "build") switchPanel("output");
    setToolchainUI();
}

// the status bar's error-check text, with a shorter version for phones (see css/statusbar.css)
function setCheckStatus() {
    let text, short;
    if (toolchain.state !== "ready") { text = "Error checking: off (load the compiler)"; short = "Checks off"; }
    else if (checkState === "checking") { text = "Checking..."; short = "Checking…"; }
    else if (pchBuilding) { text = "Preparing faster checks (one-time)..."; short = "Preparing…"; }
    else if (checkState === "failed") { text = "Error checking failed"; short = "Check failed"; }
    else if (checkState === "done") { const bad = diagnostics.some((d) => d.severity === "error"); text = bad ? "Errors found" : "✓ No errors"; short = bad ? "Errors" : "✓ OK"; }
    else { text = "Error checking: ready"; short = "Checks on"; }
    el.checkStatus.innerHTML = `<span class="cs-long">${escapeHtml(text)}</span><span class="cs-short">${escapeHtml(short)}</span>`;
    el.checkStatus.title = text;
}
