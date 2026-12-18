"use strict";
// C++ keywords, snippet suggestions and the header list.
// =================================================================
// 4. SYNTAX HIGHLIGHTING, LINE NUMBERS & INTELLISENSE EDITOR
// =================================================================
const KW_SET = new Set([
    "auto", "const", "constexpr", "if", "else", "for", "while", "do",
    "switch", "case", "default", "break", "continue", "return",
    "struct", "class", "public", "private", "protected", "virtual",
    "override", "final", "template", "typename", "namespace", "using",
    "static", "inline", "explicit", "noexcept", "nullptr", "true", "false",
    "sizeof", "decltype", "static_assert", "try", "catch", "throw", "static_cast"
]);

const TYPE_SET = new Set([
    "int", "long", "double", "float", "char", "bool", "void", "size_t", "uint32_t", "int64_t"
]);

// std: the first C++ standard (year) that has it; suggestions for newer standards stay hidden
const INTELLISENSE_ITEMS = [
    { label: "std::cout", insert: 'std::cout <<  << "\\n";', back: 9, detail: "Standard output stream" },
    { label: "std::cin", insert: "std::cin >> ;", back: 1, detail: "Standard input stream" },
    { label: "std::vector", insert: "std::vector<int> vec;", back: 0, detail: "Dynamic array (<vector>)" },
    { label: "std::string", insert: 'std::string str = "";', back: 2, detail: "Standard string (<string>)" },
    { label: "std::optional", insert: "std::optional<int> opt = std::nullopt;", back: 0, detail: "Nullable value (<optional>, C++17)", std: 2017 },
    { label: "std::variant", insert: "std::variant<int, std::string> var;", back: 0, detail: "Type-safe union (<variant>, C++17)", std: 2017 },
    { label: "std::map", insert: "std::map<std::string, int> mp;", back: 0, detail: "Sorted associative map (<map>)" },
    { label: "std::sort", insert: "std::sort(vec.begin(), vec.end());", back: 0, detail: "Sort range (<algorithm>)" },
    { label: "std::accumulate", insert: "std::accumulate(vec.begin(), vec.end(), 0)", back: 0, detail: "Sum range (<numeric>)" },
    { label: "std::make_unique", insert: "std::make_unique<>()", back: 3, detail: "Create unique_ptr (<memory>, C++14)", std: 2014 },
    { label: "std::format", insert: 'std::format("{}", )', back: 1, detail: "Format text (<format>, C++20)", std: 2020 },
    { label: "std::span", insert: "std::span<int> s(vec);", back: 0, detail: "View of contiguous data (<span>, C++20)", std: 2020 },
    { label: "std::print", insert: 'std::print("{}\\n", );', back: 2, detail: "Formatted output (<print>, C++23)", std: 2023 },
    { label: "std::println", insert: 'std::println("{}", );', back: 2, detail: "Formatted output + newline (<print>, C++23)", std: 2023 },
    { label: "main", insert: "int main() {\n    \n    return 0;\n}", back: 16, detail: "Snippet: main() entry point" },
    { label: "for", insert: "for (int i = 0; i < n; ++i) {\n    \n}", back: 2, detail: "Snippet: indexed for loop" },
    { label: "forr", insert: "for (const auto& item : container) {\n    \n}", back: 2, detail: "Snippet: range-based for loop (C++11)", std: 2011 },
    { label: "vector", insert: "std::vector<int> nums = {1, 2, 3};", back: 0, detail: "Snippet: initialized std::vector (C++11)", std: 2011 },
    { label: "structbind", insert: "const auto& [first, second] = pairOrTuple;", back: 0, detail: "Snippet: structured binding (C++17)", std: 2017 },
    { label: "optional", insert: "if (auto opt = getValue(); opt.has_value()) {\n    \n}", back: 2, detail: "Snippet: if with initializer (C++17)", std: 2017 },
    { label: "concept", insert: "template <typename T>\nconcept Name = requires(T a) { a; };", back: 0, detail: "Snippet: concept (C++20)", std: 2020 },
    { label: "ranges", insert: "for (int x : vec | std::views::filter([](int v) { return v > 0; })) {\n    \n}", back: 2, detail: "Snippet: ranges filter view (C++20)", std: 2020 }
];

// [header, first standard (year) that has it]
const HEADERS_LIST = [
    ["iostream", 0], ["vector", 0], ["string", 0], ["algorithm", 0], ["numeric", 0], ["map", 0], ["set", 0], ["memory", 0],
    ["cmath", 0], ["cstdio", 0], ["cstdlib", 0], ["cstring", 0], ["utility", 0], ["functional", 0], ["queue", 0], ["stack", 0],
    ["deque", 0], ["list", 0], ["sstream", 0], ["iomanip", 0], ["climits", 0], ["fstream", 0], ["bits/stdc++.h", 0],
    ["unordered_map", 2011], ["unordered_set", 2011], ["tuple", 2011], ["array", 2011], ["chrono", 2011], ["random", 2011], ["cstdint", 2011],
    ["optional", 2017], ["variant", 2017], ["string_view", 2017], ["any", 2017],
    ["span", 2020], ["format", 2020], ["ranges", 2020], ["concepts", 2020], ["numbers", 2020], ["bit", 2020],
    ["print", 2023], ["expected", 2023]
];
