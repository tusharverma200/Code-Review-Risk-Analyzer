// content/analyzeDiff.js
//
// MAIN ENTRY:
// Called by injectUI.js after it fetches the diff text from GitHub's DOM.
//

// Cache for loaded modules
let modulesCache = null;

async function loadDependencies() {
    if (modulesCache) return modulesCache;

    // Load all dependencies using dynamic imports with chrome.runtime.getURL
    const [githubParser, heuristics, storage] = await Promise.all([
        import(chrome.runtime.getURL("content/diffParsers/githubParser.js")),
        import(chrome.runtime.getURL("utils/heuristics.js")),
        import(chrome.runtime.getURL("utils/storage.js"))
    ]);

    modulesCache = {
        parseGitHubDiff: githubParser.parseGitHubDiff,
        scoreRiskFromHeuristics: heuristics.scoreRiskFromHeuristics,
        Storage: storage.default
    };

    return modulesCache;
}

export async function analyzeDiff(rawDiff) {
    if (!rawDiff) {
        console.warn("No diff provided to analyzeDiff()");
        return {
            riskScore: 0,
            bugProneFunctions: [],
            suspiciousChanges: [],
            explanation: "No diff text available"
        };
    }

    console.log("Analyzing diff, length:", rawDiff.length);

    // Load dependencies
    const { parseGitHubDiff, scoreRiskFromHeuristics, Storage } = await loadDependencies();

    // 1. Parse GitHub Diff → extract structured hunks (from DOM, not rawDiff text)
    const parsed = parseGitHubDiff(rawDiff);

    // 2. Load cached historical data (from your extension's storage)
    const history = await Storage.get("bugHistory") || {};

    // 3. Apply custom heuristics to calculate risk
    const heuristicResults = scoreRiskFromHeuristics(parsed, history);

    // 4. Call Gemini AI for additional analysis
    let geminiResults = null;
    try {
        const geminiResponse = await chrome.runtime.sendMessage({
            type: "ANALYZE_DIFF_WITH_AI",
            diffText: rawDiff,
            metadata: {
                fileCount: parsed.length,
                hasHistory: Object.keys(history).length > 0
            }
        });

        if (geminiResponse && geminiResponse.success && geminiResponse.result) {
            geminiResults = geminiResponse.result;
            console.log("Gemini analysis received:", geminiResults);
        } else {
            console.warn("Gemini analysis failed:", geminiResponse?.error);
        }
    } catch (err) {
        console.error("Error calling Gemini:", err);
    }

    // 5. Combine heuristics and Gemini results
    let finalRiskScore = heuristicResults.riskScore;
    let finalBugProneFunctions = [...heuristicResults.bugProneFunctions];
    let finalSuspiciousChanges = [...heuristicResults.suspiciousChanges];
    let explanation = "";

    if (geminiResults) {
        // Combine risk scores (weighted average: 40% heuristics, 60% Gemini)
        finalRiskScore = Math.round(
            heuristicResults.riskScore * 0.4 + (geminiResults.risk_score || geminiResults.riskScore || 0) * 0.6
        );

        // Merge bug-prone functions
        if (geminiResults.bugProneFunctions && Array.isArray(geminiResults.bugProneFunctions)) {
            const geminiFuncs = geminiResults.bugProneFunctions.map(f => {
                // Handle both string and object formats
                if (typeof f === 'string') {
                    return { function: f, timesFixed: 0 };
                }
                return {
                    function: f.function || f,
                    timesFixed: f.timesFixed || 0
                };
            });
            finalBugProneFunctions = [...finalBugProneFunctions, ...geminiFuncs];
        }

        // Merge suspicious changes - handle both suspicious_lines (from background.js) and suspiciousChanges (direct from geminiClient)
        const suspiciousData = geminiResults.suspicious_lines || geminiResults.suspiciousChanges || [];
        if (Array.isArray(suspiciousData) && suspiciousData.length > 0) {
            const geminiChanges = suspiciousData.map((item, idx) => {
                // Handle both object format (from background.js) and string format (from geminiClient)
                if (typeof item === 'string') {
                    return {
                        file: "unknown",
                        lineNumber: idx + 1,
                        preview: "",
                        reason: item
                    };
                }
                return {
                    file: item.file || "unknown",
                    lineNumber: item.lineNumber || item.line || idx + 1,
                    preview: item.preview || "",
                    reason: item.reason || String(item)
                };
            });
            finalSuspiciousChanges = [...finalSuspiciousChanges, ...geminiChanges];
        }

        explanation = geminiResults.explanation || "";
    }

    // 6. Prepare final API response for sidebar.js
    return {
        riskScore: finalRiskScore,
        bugProneFunctions: finalBugProneFunctions,
        suspiciousChanges: finalSuspiciousChanges,
        explanation: explanation || `Heuristic analysis found ${finalSuspiciousChanges.length} suspicious changes.`
    };
}
