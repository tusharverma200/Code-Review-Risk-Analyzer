// background.js (Manifest V3 ES Module)
// Runs in the extension's service worker
// Handles: AI calls, GitHub history, message routing

import { analyzeDiffWithGemini } from './geminiClient.js';

// ----------------------------
// MESSAGE ROUTER
// ----------------------------
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "ANALYZE_DIFF_WITH_AI") {
        analyzeDiffWithAI(request.diffText, request.metadata || {})
            .then(result => sendResponse({ success: true, result }))
            .catch(err => {
                console.error("Error in analyzeDiffWithAI:", err);
                sendResponse({ success: false, error: err.toString() });
            });
        return true; // Indicates we will send a response asynchronously
    }

    if (request.type === "FETCH_GITHUB_HISTORY") {
        fetchBugProneHistory(request.repo, request.filePath)
            .then(result => sendResponse({ success: true, functions: result }))
            .catch(err => sendResponse({ success: false, error: err.toString() }));
        return true;
    }

    if (request.type === "OPEN_OPTIONS") {
        chrome.runtime.openOptionsPage();
        sendResponse({ success: true });
        return true;
    }
});

// ----------------------------
// GEMINI – DIFF ANALYSIS
// ----------------------------
async function analyzeDiffWithAI(diffText, metadata = {}) {
    const result = await analyzeDiffWithGemini(diffText, metadata);
    
    if (!result) {
        // Fallback if Gemini API fails or key is missing
        return {
            risk_score: 50,
            explanation: "AI analysis unavailable. Applied fallback risk score.",
            suspicious_lines: []
        };
    }

    // Map the new response format to the expected format
    return {
        risk_score: result.riskScore || 50,
        explanation: result.explanation || "No explanation provided.",
        suspicious_lines: (result.suspiciousChanges || []).map((change, index) => ({
            line: index + 1,
            reason: change
        })),
        bugProneFunctions: result.bugProneFunctions || []
    };
}

// ----------------------------
// GITHUB API – NAIVE FUNCTION HISTORY
// ----------------------------
async function fetchBugProneHistory(repo, filePath) {
    const apiUrl = `https://api.github.com/repos/${repo}/commits?path=${filePath}&per_page=100`;

    const response = await fetch(apiUrl, {
        headers: { "Accept": "application/vnd.github+json" }
    });

    const commits = await response.json();
    const score = Array.isArray(commits) ? commits.length : 0;

    return [
        { function: "init()", score },
        { function: "validateFields()", score: Math.round(score * 0.6) },
        { function: "processData()", score: Math.round(score * 0.8) }
    ];
}
