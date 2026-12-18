# C++ Studio

A C++ IDE that runs completely in your browser (Clang compiled to WebAssembly). Nothing is uploaded; there is no server.

It has two modes, switched at the top of the page:

- **Studio**: a free workspace for experimenting with C++17 code (file explorer, presets, live error checking, interactive input).
- **Problems**: 90 practice problems (3 labs x 30). Each problem shows its statement, runs your code against the tests with the same limits (1 s, 1024 MB), and marks it solved when every test passes.

## Run it

The page loads the problems with `fetch`, so it must be served over HTTP (opening `index.html` directly from disk will not load them).

- **GitHub Pages**: push this folder, then Settings > Pages > deploy from the branch root.
- **Locally**: `python -m http.server` in this folder, then open http://localhost:8000

The compiler (about 100 MB) is downloaded from jsDelivr the first time you press Run or Load compiler, and cached by the browser afterwards.

## Notes for students

- **Custom tests**: 20 problems (marked with a yellow dot on the problem map) did not have their original tests available. Their tests were written for this site (the examples from the statement plus extra cases), so a result here can differ from the original acm.vgtu.lt site. The page says so on those problems.
- **Files**: problems that read `in.txt` and write `out.txt` work. The Stdin tab becomes the contents of `in.txt`, and `out.txt` is shown in the Output tab.
- **Limits**: the time limit is measured in the browser (wall clock, WebAssembly), so timings are not identical to a real judge. The memory limit is applied as the maximum WebAssembly memory. The stack is 8 MB.
- **Output check**: trailing spaces and blank lines at the end are ignored; everything else must match exactly.
- Exceptions (`try`/`throw`) are not supported by the compiler build (`-fno-exceptions`).
- Progress and your code are stored in your browser (localStorage) only.

## Adding or editing problems

Everything is plain files in `problems/`. See `problems/README.md`.

## Project structure

```
index.html              the page (markup only)
themes/midnight.css     the theme: every colour on the site (see "Themes")
css/                    styles, one file per part of the interface
  base.css                page, scrollbars, shared pieces
  topbar.css              top bar, Studio/Problems switch, buttons
  files.css               the Files explorer
  editor.css              code editor, tabs, Format/Copy/Reset
  syntax.css              code colours (uses the theme's syntax colours)
  intellisense.css        the suggestions list
  panels.css              Output, Stdin, console, resizer
  build.css               the Build tab
  problems.css            Problems mode (lab map, statement, tests)
  popups.css              confirm popups, file menu, notices, tooltips
  backup.css              the Backup panel
  settings.css            the Settings menu
  statusbar.css           the blue bar at the bottom
  responsive.css          changes for tablets and phones (loaded last)
js/                     the app, in folders by purpose (load order: the <script> list in index.html)
  core/                   constants and shared state, helpers, undo history, saving Studio files
  ui/                     Build tab summary, notices, status
  editor/                 drawing the editor, highlighter, suggestions, errors, editing helpers, Format
  compiler/               loading Clang, live error checking, the stuck-download/compile watchdog
  run/                    running programs, the Run and Compile buttons
  studio/                 the Studio file explorer
  settings/               the settings menu
  problems/               Problems mode: state, navigation, input picker, tests, switching modes
  backup/                 Backup export and import
  app/                    wiring of buttons and keys, responsive layout, and start.js (starts everything)
  workers/                the compiler and program-runner (run in the background)
problems/               the problems and tests (see problems/README.md)
```

The scripts in `js/` share one scope and run in the order they are listed in `index.html`.
Code in a file may only *call* functions from later files inside functions or event handlers,
never while the page is loading. `app/start.js` runs every setup step, in order, once the page is ready.

## Themes

All colours live in `themes/midnight.css`, in three sections:

1. **Palette**: the core colours (backgrounds, text, borders, accents). Most of the interface
   points at these, so changing the palette alone re-colours nearly everything.
2. **Syntax**: the code colours (keywords, types, functions, strings, brackets, …).
3. **Interface, by area**: one setting for each coloured part, grouped under headings
   (Top bar, Files, Code editor, Suggestions, Panels, Build tab, Problems mode, Popups,
   Backup, Settings, Status bar, Messages). A value of `var(--...)` follows the palette;
   put a colour there instead to change just that one part.

To make a new theme, copy `themes/midnight.css` (for example to `themes/paper.css`), change the
values, and point `<link id="themeCss" ...>` in `index.html` at the new file.
