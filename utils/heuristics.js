// utils/heuristics.js

// Heuristic 1: Detect swapped comparison operators
// Example: >= changed to <=, < changed to >
function detectOperatorSwap(oldLine, newLine) {
    const operators = ["<=", ">=", "<", ">", "==", "!="];

    for (const op of operators) {
        if (oldLine.includes(op) && !newLine.includes(op)) {
            return {
                type: "operator_swap",
                message: `Potential operator swap: '${op}' removed.`,
                risk: 0.7
            };
        }
        if (!oldLine.includes(op) && newLine.includes(op)) {
            return {
                type: "operator_swap",
                message: `Potential operator introduction: '${op}' added.`,
                risk: 0.6
            };
        }
    }
    return null;
}

// Heuristic 2: Boundary number tweaks (common bug source)
// Example: changed 100 → 99, or 0 → 1, etc.
function detectBoundaryChange(oldLine, newLine) {
    const numberRegex = /\b\d+\b/g;

    const oldNums = oldLine.match(numberRegex) || [];
    const newNums = newLine.match(numberRegex) || [];

    if (oldNums.length !== newNums.length) return null;

    for (let i = 0; i < oldNums.length; i++) {
        const oldNum = parseInt(oldNums[i], 10);
        const newNum = parseInt(newNums[i], 10);

        if (Math.abs(oldNum - newNum) === 1) {
            return {
                type: "off_by_one",
                message: `Boundary number changed: ${oldNum} → ${newNum}`,
                risk: 0.8
            };
        }
    }
    return null;
}

// Heuristic 3: Suspicious deletion of null/undefined checks
function detectNullCheckRemoval(oldLine, newLine) {
    const nullChecks = ["== null", "!= null", "=== null", "!== null", "undefined"];

    for (const check of nullChecks) {
        if (oldLine.includes(check) && !newLine.includes(check)) {
            return {
                type: "null_check_removed",
                message: `Null/undefined check removed: '${check}'`,
                risk: 0.75
            };
        }
    }
    return null;
}

// Combine all heuristics for a given pair of old/new lines
function analyzeLineChange(oldLine, newLine) {
    const checks = [
        detectOperatorSwap(oldLine, newLine),
        detectBoundaryChange(oldLine, newLine),
        detectNullCheckRemoval(oldLine, newLine)
    ];

    return checks.filter(result => result !== null);
}

// Main function to score risk from parsed diff and history
function scoreRiskFromHeuristics(parsedFiles, history) {
    let totalRisk = 0;
    const suspiciousChanges = [];
    const bugProneFunctions = [];

    // Process each file in the diff
    parsedFiles.forEach(file => {
        file.hunks.forEach(hunk => {
            const addedLines = hunk.lines.filter(l => l.type === "added");
            const removedLines = hunk.lines.filter(l => l.type === "removed");

            // Analyze line-by-line changes
            for (let i = 0; i < Math.min(addedLines.length, removedLines.length); i++) {
                const oldLine = removedLines[i]?.content || "";
                const newLine = addedLines[i]?.content || "";
                const issues = analyzeLineChange(oldLine, newLine);

                issues.forEach(issue => {
                    totalRisk += issue.risk * 10; // Scale to 0-100
                    suspiciousChanges.push({
                        file: file.fileName,
                        lineNumber: i + 1,
                        preview: newLine.substring(0, 50),
                        reason: issue.message
                    });
                });
            }

            // Check for suspicious patterns in added lines
            addedLines.forEach((line, idx) => {
                if (line.suspicious) {
                    totalRisk += 5;
                    suspiciousChanges.push({
                        file: file.fileName,
                        lineNumber: idx + 1,
                        preview: line.content.substring(0, 50),
                        reason: "Suspicious pattern detected"
                    });
                }
            });
        });
    });

    // Check history for bug-prone functions
    if (history && typeof history === 'object') {
        Object.entries(history).forEach(([funcName, count]) => {
            if (count > 0) {
                bugProneFunctions.push({
                    function: funcName,
                    timesFixed: count
                });
            }
        });
    }

    // Cap risk score at 100
    const riskScore = Math.min(100, Math.round(totalRisk));

    return {
        riskScore,
        bugProneFunctions,
        suspiciousChanges
    };
}

export { scoreRiskFromHeuristics };

export default {
    detectOperatorSwap,
    detectBoundaryChange,
    detectNullCheckRemoval,
    analyzeLineChange,
    scoreRiskFromHeuristics
};
