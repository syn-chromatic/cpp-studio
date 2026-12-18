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

const INTELLISENSE_ITEMS = [
    { label: "std::cout", insert: 'std::cout <<  << "\\n";', back: 9, detail: "Standard output stream" },
    { label: "std::cin", insert: "std::cin >> ;", back: 1, detail: "Standard input stream" },
    { label: "std::vector", insert: "std::vector<int> vec = {};", back: 2, detail: "Dynamic array (<vector>)" },
    { label: "std::string", insert: 'std::string str = "";', back: 2, detail: "Standard string (<string>)" },
    { label: "std::optional", insert: "std::optional<int> opt = std::nullopt;", back: 0, detail: "C++17 nullable wrapper (<optional>)" },
    { label: "std::variant", insert: "std::variant<int, std::string> var;", back: 0, detail: "C++17 type-safe union (<variant>)" },
    { label: "std::map", insert: "std::map<std::string, int> mp;", back: 0, detail: "Sorted associative map (<map>)" },
    { label: "std::sort", insert: "std::sort(vec.begin(), vec.end());", back: 0, detail: "Sort range (<algorithm>)" },
    { label: "std::accumulate", insert: "std::accumulate(vec.begin(), vec.end(), 0)", back: 0, detail: "Sum range (<numeric>)" },
    { label: "std::make_unique", insert: "std::make_unique<>()", back: 3, detail: "Create unique_ptr (<memory>)" },
    { label: "main", insert: "int main() {\n    \n    return 0;\n}", back: 16, detail: "Snippet: main() entry point" },
    { label: "for", insert: "for (int i = 0; i < n; ++i) {\n    \n}", back: 2, detail: "Snippet: indexed for loop" },
    { label: "forr", insert: "for (const auto& item : container) {\n    \n}", back: 2, detail: "Snippet: range-based for loop" },
    { label: "vector", insert: "std::vector<int> nums = {1, 2, 3};", back: 0, detail: "Snippet: initialized std::vector" },
    { label: "structbind", insert: "const auto& [first, second] = pairOrTuple;", back: 0, detail: "Snippet: C++17 structured binding" },
    { label: "optional", insert: "if (auto opt = getValue(); opt.has_value()) {\n    \n}", back: 2, detail: "Snippet: C++17 if-init optional" }
];

const HEADERS_LIST = [
    "iostream", "vector", "string", "algorithm", "numeric", "map",
    "unordered_map", "set", "optional", "variant", "tuple", "memory",
    "cmath", "cstdio", "cstdlib", "utility", "functional", "array"
];
