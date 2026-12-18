"use strict";
// Starter files of a new Studio project.
// =================================================================
// 1. PROJECT FILES & EXAMPLE PRESETS
// =================================================================
const DEFAULT_FILES = {
    "main.cpp": `#include <iostream>
#include <optional>
#include <variant>
#include <tuple>
#include <map>
#include <string>

// C++17 std::optional for safe nullable return values
std::optional<std::tuple<std::string, int, double>> findStudent(int id) {
    static const std::map<int, std::tuple<std::string, int, double>> db = {
        {101, {"Alice", 20, 3.92}},
        {102, {"Bob", 22, 3.65}},
        {103, {"Charlie", 21, 3.88}}
    };

    // C++17 if-statement with initializer
    if (auto it = db.find(id); it != db.end()) {
        return it->second;
    }
    return std::nullopt;
}

int main() {
    std::cout << "=== C++17 On-Device WebAssembly Studio ===\\n";

    for (int id : {101, 999, 103}) {
        if (auto rec = findStudent(id); rec.has_value()) {
// C++17 Structured Bindings
const auto& [name, age, gpa] = *rec;
std::cout << "[ID " << id << "] " << name
          << " | Age: " << age << " | GPA: " << gpa << "\\n";
        } else {
std::cout << "[ID " << id << "] Student record not found.\\n";
        }
    }

    int a = 14;
    int b = 28;
    std::cout << "Sum (" << a << " + " << b << ") = " << (a + b) << "\\n";
    return 0;
}`,
    "algorithms.cpp": `#include <iostream>
#include <vector>
#include <algorithm>
#include <numeric>
#include <cmath>

int main() {
    std::vector<int> values = {42, 17, 93, 8, 64, 29, 51};

    std::sort(values.begin(), values.end());

    int total = std::accumulate(values.begin(), values.end(), 0);
    double mean = static_cast<double>(total) / values.size();

    std::cout << "Sorted Vector: ";
    for (const auto& v : values) {
        std::cout << v << " ";
    }
    std::cout << "\\nCount: " << values.size()
  << " | Sum: " << total
  << " | Mean: " << mean << "\\n";
    return 0;
}`,
    "stdin_demo.cpp": `#include <iostream>
#include <vector>

int main() {
    // Reads count followed by N integers from the 'Stdin' tab
    int count = 0;
    if (!(std::cin >> count) || count <= 0) {
        std::cout << "Provide count and numbers in the Stdin tab.\\n";
        return 0;
    }

    long long sum = 0;
    std::cout << "Reading " << count << " integers from WASI stdin:\\n";
    for (int i = 0; i < count; ++i) {
        int num = 0;
        std::cin >> num;
        sum += num;
        std::cout << "  Item[" << i << "] = " << num << "\\n";
    }

    std::cout << "Total Sum = " << sum << "\\n";
    return 0;
}`
};

const PRESETS = {
    showcase: { file: "main.cpp", code: DEFAULT_FILES["main.cpp"] },
    algorithms: { file: "algorithms.cpp", code: DEFAULT_FILES["algorithms.cpp"] },
    stdin: { file: "stdin_demo.cpp", code: DEFAULT_FILES["stdin_demo.cpp"] },
    error_demo: {
        file: "main.cpp",
        code: `#include <iostream>

int main() {
    // Intentional errors to show the compiler's diagnostics:
    // 1. Missing #include <vector>
    // 2. Missing semicolon after 99
    // 3. Unused variable 'unusedCounter'
    int unusedCounter = 99
    std::vector<int> nums = {1, 2, 3};
    std::cout << "Size: " << nums.size() << "\\n";
    return 0;
}`
    }
};

const HELLO = '#include <iostream>\n\nint main() {\n    std::cout << "Hello, World!\\n";\n    return 0;\n}\n';
const STUDIO_KEY = "cppstudio.studio.v1";
