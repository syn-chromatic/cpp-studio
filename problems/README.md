# Problems

```
problems/
  index.json                 list of labs and problems (order shown on the problem map)
  lab1/1.0/
    problem.json             statement, limits, I/O type, list of tests
    tests/01.in  01.out      one pair of files per test case
    picture.png              optional, referenced from problem.json
  lab2/1/ ... lab3/30/
```

## problem.json

```json
{
  "id": "1.2", "lab": 1, "number": 2, "title": "Lab 1 - Problem 1.2",
  "io": { "type": "stdio", "input": "standard input", "output": "standard output" },
  "limits": { "time": "1 s", "time_ms": 1000, "memory": "1024 MB", "memory_mb": 1024 },
  "compare": "lines",
  "tests": {
    "origin": "original",
    "note": "",
    "cases": [ { "name": "Test 1", "in": "tests/01.in", "out": "tests/01.out", "source": "original" } ]
  },
  "statement": [ { "text": "..." }, { "heading": "Example" }, { "example": 1 }, { "picture": "picture.png" } ],
  "examples": [ { "input": "5 2", "output": "5 + 2 = 7\n5 - 2 = 3" } ]
}
```

- `io.type`: `"stdio"` (cin/cout) or `"file"` (the program reads `in.txt` and writes `out.txt`).
- `tests.origin`: `"original"` (tests copied from acm.vgtu.lt) or `"generated"` (written for this site). `"generated"` shows the "Custom tests" notice to students; put the sentence to show in `tests.note`.
- `tests.cases[].source`: `"original"`, `"example"` (taken from the statement) or `"generated"`.
- `statement` blocks are shown in order. `{"example": N}` shows `examples[N-1]`. Text like `10^6` is shown with superscripts.
- `compare`: output comparison; currently `"lines"` (ignore trailing spaces and trailing blank lines).

## Adding a problem

1. Create `problems/labN/<id>/problem.json` and a `tests/` folder with `NN.in` / `NN.out` files.
2. Add `{ "id": "<id>", "path": "labN/<id>", "io": "stdio", "tests": "original" }` to the lab in `index.json` (`io` and `tests` there only drive the markers on the problem map).

- `hide_preset` (optional, on a test case): `true` hides it from the "Insert default input" buttons, used when its input is empty or identical to an example.
