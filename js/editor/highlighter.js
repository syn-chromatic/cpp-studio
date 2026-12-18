"use strict";
// C++ syntax highlighter (lexer + classifier).
// ---- C++ highlighter: real lexer + context classifier (VS Code Dark+ colours, bracket-pair colours) ----
const HL = (() => {
    // first standard (year) in which these are keywords; before that they're ordinary names
    const KW_SINCE = { co_await: 2020, co_return: 2020, co_yield: 2020, consteval: 2020, constinit: 2020, concept: 2020, requires: 2020, char8_t: 2020,
        nullptr: 2011, constexpr: 2011, decltype: 2011, static_assert: 2011, noexcept: 2011, alignof: 2011, alignas: 2011, thread_local: 2011,
        char16_t: 2011, char32_t: 2011 };
    const ALL_CTL = new Set(["if", "else", "for", "while", "do", "switch", "case", "default", "break", "continue", "return", "goto", "try", "catch", "throw", "co_await", "co_return", "co_yield"]);
    const ALL_PRIM = new Set(["int", "long", "short", "char", "bool", "float", "double", "void", "signed", "unsigned", "auto", "wchar_t", "char8_t", "char16_t", "char32_t"]);
    const ALL_KW = new Set(["const", "constexpr", "consteval", "constinit", "static", "extern", "inline", "virtual", "explicit", "mutable", "volatile", "register", "thread_local", "friend", "typedef", "typename", "template", "class", "struct", "union", "enum", "namespace", "using", "public", "private", "protected", "operator", "noexcept", "override", "final", "decltype", "sizeof", "alignof", "alignas", "typeid", "new", "delete", "this", "true", "false", "nullptr", "static_cast", "dynamic_cast", "const_cast", "reinterpret_cast", "static_assert", "concept", "requires", "export", "asm", "and", "or", "not", "xor", "bitand", "bitor", "compl", "and_eq", "or_eq", "xor_eq", "not_eq", "NULL"]);
    const ALL_DECL_MODS = new Set(["const", "constexpr", "consteval", "constinit", "static", "extern", "inline", "virtual", "explicit", "mutable", "volatile", "register", "thread_local", "friend", "typename", "unsigned", "signed"]);
    const ALL_NAMES_TYPE = new Set(["class", "struct", "union", "enum", "typename", "namespace", "concept"]);
    let CTL, PRIM, KW, DECL_MODS, NAMES_TYPE, setsYear = -1;
    const keep = (set, y) => new Set([...set].filter((w) => !(w in KW_SINCE) || KW_SINCE[w] <= y));
    function syncStdSets() {
        const y = typeof cppStdYear === "function" ? cppStdYear() : 2017;
        if (y === setsYear) return;
        setsYear = y;
        CTL = keep(ALL_CTL, y); PRIM = keep(ALL_PRIM, y); KW = keep(ALL_KW, y); DECL_MODS = keep(ALL_DECL_MODS, y); NAMES_TYPE = keep(ALL_NAMES_TYPE, y);
    }
    syncStdSets();
    const LIB_TYPES = new Set(("string wstring u16string u32string string_view vector array deque list forward_list map multimap set multiset " +
        "unordered_map unordered_set unordered_multimap unordered_multiset stack queue priority_queue pair tuple optional variant any " +
        "bitset complex function unique_ptr shared_ptr weak_ptr iterator const_iterator reverse_iterator istream ostream iostream " +
        "ifstream ofstream fstream stringstream istringstream ostringstream streambuf ios ios_base streamsize size_t ssize_t ptrdiff_t " +
        "int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t intmax_t uintmax_t intptr_t uintptr_t nullptr_t max_align_t byte " +
        "mt19937 mt19937_64 random_device default_random_engine uniform_int_distribution uniform_real_distribution normal_distribution " +
        "numeric_limits less greater less_equal greater_equal equal_to hash plus minus multiplies initializer_list regex smatch cmatch " +
        "thread mutex lock_guard unique_lock condition_variable atomic exception runtime_error logic_error out_of_range invalid_argument " +
        "length_error overflow_error bad_alloc allocator FILE time_t clock_t div_t ldiv_t lldiv_t valarray span ratio duration time_point " +
        "steady_clock system_clock high_resolution_clock nanoseconds microseconds milliseconds seconds minutes hours " +
        "back_insert_iterator insert_iterator istream_iterator ostream_iterator size_type value_type difference_type reference pointer").split(" "));
    const LIB_FUNCS = new Set("endl ends flush ws boolalpha noboolalpha showpoint noshowpoint showpos noshowpos uppercase nouppercase fixed scientific hexfloat defaultfloat hex dec oct left right internal skipws noskipws unitbuf nounitbuf".split(" "));
    const LIB_MACROS = new Set("EOF INT_MAX INT_MIN UINT_MAX LONG_MAX LONG_MIN ULONG_MAX LLONG_MAX LLONG_MIN ULLONG_MAX SHRT_MAX SHRT_MIN USHRT_MAX CHAR_MAX CHAR_MIN CHAR_BIT SCHAR_MAX SCHAR_MIN UCHAR_MAX SIZE_MAX DBL_MAX DBL_MIN DBL_EPSILON FLT_MAX FLT_MIN FLT_EPSILON LDBL_MAX M_PI M_E M_SQRT2 RAND_MAX EXIT_SUCCESS EXIT_FAILURE assert INFINITY NAN HUGE_VAL __LINE__ __FILE__ __func__ __cplusplus __VA_ARGS__ stdin stdout stderr".split(" "));
    const OPS = ["<<=", ">>=", "<=>", "...", "->*", "::", "->", "++", "--", "<<", ">>", "<=", ">=", "==", "!=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", ".*", "##"];
    const ESC_RX = /\\(?:x[0-9a-fA-F]+|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[0-7]{1,3}|\r?\n|.)/g;
    const PH_RX = /%(?:%|[-+ #0']*(?:\*|\d+)?(?:\.(?:\*|\d+))?(?:hh|h|ll|l|L|z|j|t|q)?[diouxXeEfFgGaAcspn])/g;
    const isIdStart = (c) => /[A-Za-z_$]/.test(c);
    const WS_Y = /[ \t\r\f\v]+/y, ID_Y = /[A-Za-z_$][\w$]*/y;
    const isDigit = (k) => k >= 48 && k <= 57;
    const isIdK = (k) => (k >= 65 && k <= 90) || (k >= 97 && k <= 122) || k === 95 || k === 36;

    function lex(s) {
        const T = [];
        let i = 0, lineStart = true, pp = null; // pp: {dir, line}
        let ppLine = 0;
        const push = (k, v, x) => { T.push({ k, v, pp: pp ? pp.id : 0, dir: pp ? pp.dir : "", raw: !!(x && x.raw), tmplEnd: false }); };
        while (i < s.length) {
            const c = s[i], k0 = s.charCodeAt(i), k1 = s.charCodeAt(i + 1);
            if (c === "\n") {
                push("nl", "\n");
                i++;
                if (pp && s[i - 2] !== "\\" && !(s[i - 2] === "\r" && s[i - 3] === "\\")) pp = null;
                lineStart = true;
                continue;
            }
            let m;
            if (k0 === 32 || k0 === 9 || k0 === 13 || k0 === 12 || k0 === 11) {
                WS_Y.lastIndex = i; m = WS_Y.exec(s); const w = m[0].length > 200 ? m[0].slice(0, 200) : m[0];
                push("ws", w); i += w.length; continue;
            }
            if (k0 === 47 && k1 === 47) {
                let j = i;
                while (j < s.length && !(s[j] === "\n" && s[j - 1] !== "\\")) j++;
                push("cmt", s.slice(i, j)); i = j; continue;
            }
            if (k0 === 47 && k1 === 42) {
                let j = s.indexOf("*/", i + 2); j = j < 0 ? s.length : j + 2;
                push("cmt", s.slice(i, j)); i = j; continue;
            }
            if (c === "#" && lineStart) {
                m = /^#\s*([A-Za-z_]\w*)?/.exec(s.slice(i, i + 80));
                pp = { dir: m[1] || "", id: ++ppLine };
                push("dir", m[0]); i += m[0].length; lineStart = false;
                if (/^(include|include_next|import)$/.test(pp.dir)) {
                    const w = /^[ \t]*/.exec(s.slice(i))[0];
                    if (w) { push("ws", w); i += w.length; }
                    if (s[i] === "<") { let j = i; while (j < s.length && s[j] !== ">" && s[j] !== "\n") j++; if (s[j] === ">") j++; push("hdr", s.slice(i, j)); i = j; }
                }
                continue;
            }
            lineStart = false;
            // raw string
            if ((m = /^(?:u8|u|U|L)?R"([^()\\\s"]{0,16})\(/.exec(s.slice(i, i + 24)))) {
                const close = ")" + m[1] + '"';
                let j = s.indexOf(close, i + m[0].length); j = j < 0 ? s.length : j + close.length;
                push("str", s.slice(i, j), { raw: true }); i = j; continue;
            }
            if ((m = /^(?:u8|u|U|L)?(["'])/.exec(s.slice(i, i + 3)))) {
                const q = m[1];
                let j = i + m[0].length;
                while (j < s.length && s[j] !== q && s[j] !== "\n") j += s[j] === "\\" ? 2 : 1;
                if (s[j] === q) j++;
                if (q === '"') { const sx = /^[A-Za-z_]\w*/.exec(s.slice(j, j + 30)); if (sx) j += sx[0].length; }
                push(q === '"' ? "str" : "chr", s.slice(i, j)); i = j; continue;
            }
            if (isDigit(k0) || (k0 === 46 && isDigit(k1))) {
                m = /^(?:0[xX][0-9a-fA-F']*(?:\.[0-9a-fA-F']*)?(?:[pP][+-]?[0-9']+)?|0[bB][01']+|(?:[0-9][0-9']*\.?[0-9']*|\.[0-9][0-9']*)(?:[eE][+-]?[0-9']+)?)[A-Za-z_0-9]*/.exec(s.slice(i, i + 80));
                push("num", m[0]); i += m[0].length; continue;
            }
            if (isIdK(k0)) {
                ID_Y.lastIndex = i; m = ID_Y.exec(s); const w = m[0].length > 200 ? m[0].slice(0, 200) : m[0];
                push("id", w); i += w.length; continue;
            }
            if ("()[]{}".includes(c)) { push("br", c); i++; continue; }
            let op = c;
            for (const o of OPS) if (s.startsWith(o, i)) { op = o; break; }
            push("op", op); i += op.length;
        }
        return T;
    }

    // collect names declared in this file (types, macros, enum members, functions) from a comment/string-free copy
    function collect(T) {
        const clean = T.map((t) => (t.k === "cmt" || t.k === "str" || t.k === "chr") ? (t.v.includes("\n") ? "\n".repeat(t.v.split("\n").length - 1) : " ") : t.v).join("");
        const types = new Set(), macros = new Set(), enums = new Set();
        let m;
        const rx = (r, f) => { r.lastIndex = 0; while ((m = r.exec(clean))) f(m); };
        rx(/\b(?:class|struct|union|enum(?:\s+(?:class|struct))?)\s+(?:\[\[[^\]]*\]\]\s*)?(?:alignas\s*\([^)]*\)\s*)?([A-Za-z_]\w*)/g, (m) => types.add(m[1]));
        rx(/\busing\s+([A-Za-z_]\w*)\s*=/g, (m) => types.add(m[1]));
        rx(/\btypedef\b([^;{}]*?)\b([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*;/g, (m) => types.add(m[2]));
        rx(/\btypedef\b[^;{}]*?\(\s*\*\s*([A-Za-z_]\w*)\s*\)/g, (m) => types.add(m[1]));
        rx(/\btemplate\s*<([^;{}]*?)>\s*(?=[A-Za-z_])/g, (m) => { const r2 = /\b(?:typename|class)\s*(?:\.\.\.)?\s*([A-Za-z_]\w*)/g; let k; while ((k = r2.exec(m[1]))) types.add(k[1]); });
        rx(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)/gm, (m) => macros.add(m[1]));
        rx(/\benum\b[^{;()]*\{([^}]*)\}/g, (m) => m[1].split(",").forEach((p) => { const k = /^\s*([A-Za-z_]\w*)/.exec(p); if (k) enums.add(k[1]); }));
        ["class", "struct", "union", "enum", "typename"].forEach((k) => types.delete(k));
        return { types, macros, enums };
    }

    function classify(T, info, pass1) {
        const cls = new Array(T.length).fill("");
        const sig = [];
        T.forEach((t, i) => { if (t.k !== "ws" && t.k !== "nl" && t.k !== "cmt") sig.push(i); });
        const typeEnd = new Set();      // sig positions that end a type (for declarations)
        const tmplType = new Set();     // sig positions inside template arguments of a type
        const declVars = new Set(), declFns = new Set();
        const scope = ["ns"];
        let initList = false;
        const V = (p) => (p >= 0 && p < sig.length ? T[sig[p]].v : "");
        const K = (p) => (p >= 0 && p < sig.length ? T[sig[p]].k : "");
        const samePP = (a, b) => a >= 0 && b >= 0 && a < sig.length && b < sig.length && T[sig[a]].pp === T[sig[b]].pp;
        const top = () => scope[scope.length - 1];

        // match template args starting at sig p (which is "<"); returns sig index of closing ">" or -1
        function tmplClose(p) {
            let depth = 0;
            for (let q = p; q < sig.length && q < p + 80; q++) {
                if (!samePP(p, q)) return -1;
                const v = V(q), k = K(q);
                if (v === "<") depth++;
                else if (v === ">") { depth--; if (depth === 0) return q; }
                else if (v === ">>") { depth -= 2; if (depth <= 0) return depth === 0 ? q : -1; }
                else if (k === "op" && !["::", ",", "*", "&", "...", "-", "+"].includes(v)) return -1;
                else if (k === "br" && (v === "{" || v === "}")) return -1;
                else if (k === "id" && CTL.has(v)) return -1;
            }
            return -1;
        }
        function scopeKind(p) { // p is sig index of "{"
            let hasParen = false;
            const pv = V(p - 1);
            if (pv === "=" || pv === "return" || pv === "," || pv === "(" || pv === "[" || pv === "{") return "init";
            for (let q = p - 1; q >= 0 && q > p - 60; q--) {
                const v = V(q);
                if (v === ";" || v === "{" || v === "}") break;
                if (T[sig[q]].pp) break;
                if (v === ")") hasParen = true;
                if (v === "namespace" || (v === "extern" && K(q + 1) === "str")) return "ns";
                if ((v === "class" || v === "struct" || v === "union" || v === "enum") && !hasParen && V(q - 1) !== "<" && V(q - 1) !== ",") return v === "enum" ? "enum" : "class";
            }
            return "block";
        }
        const startish = (p) => {
            const v = V(p);
            return p < 0 || v === ";" || v === "{" || v === "}" || v === "(" || v === "," || v === "<" || v === ":" || DECL_MODS.has(v) || v === "template" || (v === ">" && T[sig[p]].tmplEnd) || T[sig[p]].pp !== T[sig[p + 1]].pp;
        };
        const stmtStart = (p) => { const v = V(p); return p < 0 || v === ";" || v === "{" || v === "}" || v === ":" || DECL_MODS.has(v) || (v === ">" && T[sig[p]].tmplEnd) || T[sig[p]].pp !== T[sig[p + 1]].pp; };

        for (let p = 0; p < sig.length; p++) {
            const ti = sig[p], t = T[ti], v = t.v;
            if (t.pp) { // preprocessor line
                if (t.k === "dir") cls[ti] = "dir";
                else if (t.k === "hdr") cls[ti] = "str";
                else if (t.k === "str" || t.k === "chr") cls[ti] = "str";
                else if (t.k === "num") cls[ti] = "num";
                else if (t.k === "id") {
                    const first = V(p - 1) && T[sig[p - 1]].k === "dir" && samePP(p, p - 1);
                    if (t.dir === "define" && first) cls[ti] = "macro";
                    else if (t.dir === "define" && p >= 2 && T[sig[p - 1]].pp === t.pp) {
                        // macro parameters: inside the (...) right after the name
                        let q = p - 1, inParams = false;
                        while (q >= 0 && T[sig[q]].pp === t.pp && T[sig[q]].k !== "dir") { if (V(q) === ")") break; if (V(q) === "(" && cls[sig[q - 1]] === "macro" && T[sig[q] - 1] === T[sig[q - 1]]) { inParams = true; break; } q--; }
                        if (inParams) cls[ti] = "var";
                    }
                    if (!cls[ti]) {
                        if (v === "defined") cls[ti] = "kw";
                        else if (t.dir === "pragma") cls[ti] = "";
                        else if (t.dir === "error" || t.dir === "warning") cls[ti] = "str";
                        else if (info.macros.has(v) || LIB_MACROS.has(v)) cls[ti] = "macro";
                        else if (t.dir === "define") cls[ti] = "";
                        else if (/^(if|ifdef|ifndef|elif|elifdef|elifndef|undef)$/.test(t.dir)) cls[ti] = "macro";
                    }
                    if (cls[ti] === "" && t.dir === "define") {
                        // define body: classify as code
                        cls[ti] = classifyIdent(p);
                    }
                }
                continue;
            }
            if (t.k === "str" || t.k === "chr") { cls[ti] = "str"; continue; }
            if (t.k === "num") { cls[ti] = "num"; continue; }
            if (t.k === "br") {
                if (v === "{") { scope.push(scopeKind(p)); initList = false; }
                else if (v === "}" && scope.length > 1) scope.pop();
                continue;
            }
            if (t.k === "op") {
                if (v === ":" && V(p - 1) === ")" && top() !== "block" && top() !== "init") initList = true;
                if (v === ";") initList = false;
                if ((v === "*" || v === "&" || v === "&&" || v === "...") && typeEnd.has(p - 1)) typeEnd.add(p);
                if (V(p - 1) === "operator") cls[ti] = "fn";
                continue;
            }
            if (t.k === "id") cls[ti] = classifyIdent(p);
        }

        function classifyIdent(p) {
            const ti = sig[p], v = T[ti].v, pv = V(p - 1), nv = V(p + 1), nk = K(p + 1);
            const inPP = !!T[ti].pp;
            const nx = inPP && !samePP(p, p + 1) ? "" : nv;
            const pvv = inPP && !samePP(p, p - 1) ? "" : pv;
            if (CTL.has(v)) return "ctl";
            if (PRIM.has(v)) { typeEnd.add(p); return "kw"; }
            if (KW.has(v)) {
                if ((v === "const" || v === "volatile") && typeEnd.has(p - 1)) typeEnd.add(p);
                return v === "NULL" ? "macro" : "kw";
            }
            if (pvv === "." || pvv === "->" || pvv === ".*" || pvv === "->*") {
                if (nx === "(") return "fn";
                if (nx === "<") { const c = tmplClose(p + 1); if (c > 0 && V(c + 1) === "(") return "fn"; }
                return "var";
            }
            if (nx === "::") return "type";
            if (NAMES_TYPE.has(pvv) || (pvv === "class" || pvv === "struct")) { typeEnd.add(p); return "type"; }
            if (pvv === "using" && nx === "=") return "type";
            if (pvv === "goto") return "";
            if (info.macros.has(v)) return "macro";
            if (info.enums.has(v)) return "enum";
            const declaredVar = info.vars && info.vars.has(v);
            const isType = info.types.has(v) || (!declaredVar && LIB_TYPES.has(v));
            if (isType) {
                typeEnd.add(p);
                if (nx === "<") { const c = tmplClose(p + 1); if (c > 0) { T[sig[c]].tmplEnd = true; typeEnd.add(c); for (let q = p + 2; q < c; q++) tmplType.add(q); } }
                return "type";
            }
            if (LIB_MACROS.has(v)) return "macro";
            if (initList && (nx === "(" || nx === "{") && (pvv === ":" || pvv === ",")) return "var";
            if (nx === "(") {
                if (typeEnd.has(p - 1)) {
                    const sc = top();
                    if (sc === "block" || sc === "init") { if (pass1) declVars.add(v); return "var"; }
                    if (pass1) declFns.add(v);
                    return "fn";
                }
                if (pvv === "~") return "fn";
                if (/^[A-Z][a-z]\w*$/.test(v) && info.types.has(v)) return "type";
                return "fn";
            }
            if (nx === "<") {
                const c = tmplClose(p + 1);
                if (c > 0) {
                    const after = V(c + 1);
                    for (let q = p + 2; q < c; q++) tmplType.add(q);
                    T[sig[c]].tmplEnd = true;
                    if (after === "(") return "fn";
                    typeEnd.add(c);
                    return "type";
                }
            }
            if (tmplType.has(p) && (nk === "op" || nk === "br" || nk === "") && nx !== "(") {
                if (/^[A-Z][A-Z0-9_]+$/.test(v)) return "const";
                if (!(info.vars && info.vars.has(v))) { typeEnd.add(p); return "type"; }
            }
            // declaration: Type name / Type* name / Type& name
            const nextIsDeclarator = (nk === "id" && !CTL.has(nx) && !(KW.has(nx) && nx !== "const" && nx !== "volatile" && nx !== "operator"))
                || ((nx === "*" || nx === "&" || nx === "&&") && K(p + 2) === "id" && !KW.has(V(p + 2)) && (stmtStart(p - 1) || (top() !== "block" && top() !== "init" && startish(p - 1))));
            if (nextIsDeclarator && startish(p - 1) && !typeEnd.has(p - 1)) { typeEnd.add(p); return "type"; }
            if (nx === "{" && /^[A-Z]/.test(v) && /[a-z]/.test(v) && !typeEnd.has(p - 1)) return "type";
            if (typeEnd.has(p - 1) && pass1) declVars.add(v);
            if (info.fns && info.fns.has(v) && !(info.vars && info.vars.has(v))) return "fn";
            if (LIB_FUNCS.has(v)) return "fn";
            if (/^[A-Z][A-Z0-9_]+$/.test(v)) return "const";
            return "var";
        }
        return { cls, declVars, declFns };
    }

    function bracketColors(T) {
        const out = new Array(T.length).fill("");
        const stack = [];
        const pair = { ")": "(", "]": "[", "}": "{" };
        T.forEach((t, i) => {
            if (t.k !== "br") return;
            if ("([{".includes(t.v)) { out[i] = "b" + (stack.length % 3); stack.push(t.v); }
            else if (stack.length && stack[stack.length - 1] === pair[t.v]) { stack.pop(); out[i] = "b" + (stack.length % 3); }
            else out[i] = "bad";
        });
        return out;
    }

    const ESC_NEED = /[&<>]/;
    const esc = (x) => ESC_NEED.test(x) ? x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : x;
    function pieces(t, c) {
        if (c !== "str" || t.raw || t.k === "hdr") return [[c, t.v]];
        const out = [];
        const marks = [];
        let m;
        ESC_RX.lastIndex = 0; while ((m = ESC_RX.exec(t.v))) marks.push([m.index, m[0].length, "esc"]);
        if (t.k === "str") { PH_RX.lastIndex = 0; while ((m = PH_RX.exec(t.v))) if (!marks.some((k) => m.index >= k[0] && m.index < k[0] + k[1])) marks.push([m.index, m[0].length, "ph"]); }
        marks.sort((a, b) => a[0] - b[0]);
        let pos = 0;
        for (const [a, len, k] of marks) { if (a < pos) continue; if (a > pos) out.push(["str", t.v.slice(pos, a)]); out.push([k, t.v.slice(a, a + len)]); pos = a + len; }
        if (pos < t.v.length) out.push(["str", t.v.slice(pos)]);
        return out;
    }

    return function highlight(code) {
        syncStdSets();
        const T = lex(code);
        const info = collect(T);
        const r1 = classify(T, info, true);
        info.vars = r1.declVars; info.fns = r1.declFns;
        for (let i = 0; i < T.length; i++) T[i].tmplEnd = false;
        const { cls } = classify(T, info, false);
        const br = bracketColors(T);
        const lines = [];
        let cur = [];
        const emit = (pc, text) => {
            if (text.indexOf("\n") < 0) { if (text) cur.push(pc ? `<span class="hl-${pc}">${esc(text)}</span>` : esc(text)); return; }
            const parts = text.split("\n");
            for (let j = 0; j < parts.length; j++) {
                if (j > 0) { lines.push(cur.join("")); cur = []; }
                const part = parts[j];
                if (part) cur.push(pc ? `<span class="hl-${pc}">${esc(part)}</span>` : esc(part));
            }
        };
        for (let i = 0; i < T.length; i++) {
            const t = T[i];
            const c = t.k === "cmt" ? "cmt" : t.k === "br" ? br[i] : cls[i];
            if (c === "str" && !t.raw && t.k !== "hdr") { for (const [pc, text] of pieces(t, c)) emit(pc, text); }
            else emit(c, t.v);
        }
        lines.push(cur.join(""));
        return lines;
    };
})();
