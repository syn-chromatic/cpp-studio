"use strict";
// Starts the app once the page is ready. The order of the steps matters.
function startApp() {
    initEditorState();
    initDiagnosticHover();
    initHoverCards();
    initShortcuts();
    initEditorInput();
    initSettings();
    applySettings();
    initEditorKeys();
    initToolbar();
    initOutputAndStdin();
    initSplitResizer();
    initErrorReporting();
    initQuickFixes();
    initEnvironmentChecks();
    initProblems();          // also sets up Backup and reopens Problems mode if it was open
    initMobilePanes();
    initExplorerDrawer();
    initPanelTabRows();
    initHeaderFit();
    initProblemGridArrows();
    initModeHint();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startApp);
else startApp();
