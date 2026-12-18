"use strict";

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { initEvents(); initProblems(); });
} else {
    initEvents();
    initProblems();
}
