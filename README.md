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
