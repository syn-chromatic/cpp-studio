"use strict";
// Lab tabs, the problem grid and the problem statement.
// ---------- navigation ----------
function renderNav() {
    if (!problemsIndex) return;
    const labs = problemsIndex.labs;
    const solvedIn = (l) => l.problems.filter((p) => statusOf(l.id, p.id) === "solved").length;
    $("labTabs").innerHTML = labs.map((l) => {
        const solved = solvedIn(l);
        return `<button type="button" role="option" aria-selected="${l.id === curLab}" class="lab-tab${l.id === curLab ? " active" : ""}" data-lab="${l.id}">${escapeHtml(l.title)}<span class="lab-count${solved === l.problems.length ? " full" : ""}">${solved}/${l.problems.length}</span></button>`;
    }).join("");
    const lab = labs.find((l) => l.id === curLab);
    // the lab button: name, then the solved count in its darker half
    const solvedHere = solvedIn(lab);
    $("labBtnName").textContent = lab.title;
    $("labBtnCount").innerHTML = `${solvedHere}/${lab.problems.length}${ICONS.chevDown}`;
    $("labBtn").classList.toggle("full", solvedHere === lab.problems.length);
    $("problemGrid").innerHTML = lab.problems.map((p) => {
        const st = statusOf(lab.id, p.id);
        const cur = currentProblem && currentProblem.lab === lab.id && currentProblem.id === p.id;
        const extra = (p.tests === "generated" ? " - custom tests" : "") + (p.io === "file" ? " - in.txt/out.txt" : "");
        return `<button class="pcell ${st}${cur ? " current" : ""}" data-id="${escapeHtml(p.id)}" title="${escapeHtml(`Problem ${p.id} - ${st}${extra}`)}">${escapeHtml(p.id)}${p.tests === "generated" ? '<i class="mk-custom"></i>' : ""}${p.io === "file" ? '<i class="mk-file"></i>' : ""}</button>`;
    }).join("");
    const g = $("problemGrid"), c = g.querySelector(".current");
    if (c && g.scrollWidth > g.clientWidth) g.scrollLeft = c.offsetLeft - (g.clientWidth - c.offsetWidth) / 2;
}

function neighbours() {
    const flat = [];
    problemsIndex.labs.forEach((l) => l.problems.forEach((p) => flat.push({ lab: l.id, id: p.id })));
    const i = flat.findIndex((x) => currentProblem && x.lab === currentProblem.lab && x.id === currentProblem.id);
    return { prev: flat[i - 1] || null, next: flat[i + 1] || null, pos: i + 1, total: flat.length };
}

// ---------- statement ----------
function renderStatement() {
    const p = currentProblem;
    const nb = neighbours();
    $("ppBarTitle").textContent = p.title;
    const isFile = p.io.type === "file";
    const lblIn = isFile ? "in.txt:" : "standard input:";
    const lblOut = isFile ? "out.txt:" : "standard output:";
    const parts = p.statement.map((b) => {
        if (b.text !== undefined) return `<p>${escapeHtml(sup(b.text))}</p>`;
        if (b.heading !== undefined) return `<h3>${escapeHtml(b.heading)}</h3>`;
        if (b.picture !== undefined) return `<img class="pp-pic" src="${escapeHtml(p._base + b.picture)}" alt="Illustration for problem ${escapeHtml(p.id)}">`;
        const ex = p.examples[b.example - 1];
        if (!ex) return "";
        return `<div class="pp-ex"><div><div class="pp-lbl">${lblIn}</div><pre class="pp-pre">${escapeHtml(ex.input)}</pre></div><div><div class="pp-lbl">${lblOut}</div><pre class="pp-pre">${escapeHtml(ex.output)}</pre></div></div>`;
    });
    const custom = p.tests.origin === "generated";
    const badge = custom
        ? `<span class="tests-badge custom" title="${escapeHtml(p.tests.note)}">&#9888; Custom tests: not the original acm.vgtu.lt tests</span>`
        : `<span class="tests-badge" title="These are the tests shown on the original acm.vgtu.lt site.">Original tests</span>`;
    $("problemPane").innerHTML =
        `<div class="pp-top"><button id="ppPrev"${nb.prev ? "" : " disabled"} aria-label="Previous problem">${ICONS.left}</button><span>Lab ${p.lab} &middot; ${nb.pos} / ${nb.total}</span><button id="ppNext"${nb.next ? "" : " disabled"} aria-label="Next problem">${ICONS.right}</button></div>` +
        `<h1>${escapeHtml(p.title)}</h1>` +
        `<div class="pp-meta">Input file name: <b>${escapeHtml(p.io.input)}</b><br>Output file name: <b>${escapeHtml(p.io.output)}</b><br>Time limit: <b>${escapeHtml(p.limits.time)}</b> &nbsp; Memory limit: <b>${escapeHtml(p.limits.memory)}</b></div>` +
        badge + `<div style="height:1px;background:var(--bg-input);margin:14px 0"></div>` + parts.join("");
    $("ppPrev").onclick = () => { if (nb.prev) openProblem(nb.prev.lab, nb.prev.id); };
    $("ppNext").onclick = () => { if (nb.next) openProblem(nb.next.lab, nb.next.id); };
    $("problemPane").scrollTop = 0;
}
