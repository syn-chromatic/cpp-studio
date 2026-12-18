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
data/std-symbols.json   standard-library name -> header table for the "Add #include" fixes (from LLVM, see below)
problems/               the problems and tests (see problems/README.md)
```

The scripts in `js/` share one scope and run in the order they are listed in `index.html`.
Code in a file may only *call* functions from later files inside functions or event handlers,
never while the page is loading. `app/start.js` runs every setup step, in order, once the page is ready.

## Themes

Pick a theme in **Settings → Theme**. Every file in `themes/` is a theme:

- `midnight.css`: dark, the default
- `ember.css`: warm charcoal with ember-orange highlights
- `forest.css`: deep green-black with moss green and amber
- `rosewood.css`: dark plum with rose and gold
- `amber-crt.css`: retro terminal, everything in amber phosphor
- `cream-dark.css`: cream panels around a dark "glass" editor and output with orange code (inspired by WaveTrx)
- `cream-light.css`: all cream, paper-white editor (inspired by WaveTrx)
- `matcha.css`: soft sage green, light

The order in the Theme dropdown is the order in `themes/index.json`.

Every theme file has the same variables, in four sections:

1. **Theme info**: the name shown in the dropdown (`--theme-name`), `light` or `dark`
   (`--theme-kind`), and the three colour chips next to the name (`--theme-swatch-panels`,
   `-editor`, `-accent`). The chips can point at the theme's own colours with `var(--...)`.
   All of these are optional: without them the file name and the theme's main colours are used.
2. **Palette**: the core colours (backgrounds, text, borders, accents). Most of the interface
   points at these, so changing the palette alone re-colours nearly everything.
3. **Syntax**: the code colours (keywords, types, functions, strings, brackets, …).
4. **Interface, by area**: one setting for each coloured part, grouped under headings
   (Top bar, Files, Code editor, Suggestions, Panels, Build tab, Problems mode, Popups,
   Backup, Settings, Status bar, Messages). A value of `var(--...)` follows the palette;
   put a colour there instead to change just that one part.

To add a theme: put its `.css` file in `themes/` and add its file name to `themes/index.json`
(one line per theme). That's all: the Settings menu reads each theme's name and chips from the
file itself. Midnight is always loaded underneath the chosen theme, so a theme only needs the
variables it changes; anything it leaves out stays as in Midnight.

## Keyboard shortcuts

Shift+Alt+F formats, Alt+S comments the selected lines, Alt+D uncomments them and Ctrl+S saves
(instead of the browser's "Save page as"). They can be turned off in Settings → Keyboard shortcuts,
and Settings → Shortcut map lists them with the built-in Ctrl+Enter, Ctrl+/ and Ctrl+Space. Keys are
matched by position, so they work with any keyboard layout.

## Hover

Hovering a function call shows what it takes, with arrows to go through every way to call it
(overloads). It comes from Clang's code completion, the same request the suggestion list uses, so it
knows the standard library, your own functions and your other Studio files. If there's an error at
the same spot, it shows in its own card underneath; Clang's notes are folded away, and identical
notes are shown once, as a small pile with "(N times)".

## Matching iRunner (Microsoft Visual C++)

iRunner compiles with Microsoft Visual C++ 2017, whose standard headers differ from LLVM's libc++
used here. Two checks make code that iRunner would reject fail here too:

- **Headers newer than the chosen standard** are an error on the `#include` line (libc++ ships
  them empty, so they would quietly compile). Only includes in your own file count; the library's
  own internal includes are left alone.
- **Missing headers**: every standard name you use must have its header included (`string` needs
  `<string>`, `sort` needs `<algorithm>`), even when another header happened to bring it in here.
  Clang decides which names are standard: the file is checked once more without
  `using namespace std;` and with calls written as `(name)(...)` (no argument-dependent lookup).
  Names Visual C++ always provides (`min`, `max`, `size_t`, anything from `<utility>`) are not
  reported, and neither are C functions like `memset`. Run and Tests stop until it's fixed, and
  each error has a Fix that adds the include.

## Quick fixes

When Clang reports an error that has a safe fix, the error popup shows a **Fix** button with what
it does next to it (for example "adds #include <iostream>"), and a bar above the code lists every fix,
each with an ⓘ that explains it, plus **Fix all**. With one error the bar waits 2 seconds after the
check, so it doesn't jump in while you type; with two or more it shows straight away. The wording is
from a hand-written table and is only used when Clang's edit is exactly what the text says; anything
else shows Clang's own message. Nothing is ever changed without a click, and **Fix all** only applies
fixes that are certain: includes for standard names with one right header, and Clang's own fixes
that are not "did you mean ...?" guesses. Everything else (ambiguous names like `abs`, alternatives
like `=` vs `==`) waits for you to pick.

`data/std-symbols.json` is made from LLVM's standard-library tables
(`clang/lib/Tooling/Inclusions/Stdlib`, the data clangd's include fixer uses; Apache License 2.0
with LLVM Exceptions), limited to the headers this compiler's libc++ has.
