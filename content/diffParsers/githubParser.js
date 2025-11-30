// content/diffParsers/githubParser.js

/**
 * GitHub Diff Parser
 * Extracts structured change data from GitHub's PR diff DOM.
 * This will be used by analyzeDiff.js and the AI risk analyzer.
 */

export function parseGitHubDiff(rawDiff) {
    // Parse from DOM (rawDiff is kept for future text-based parsing)
    const files = [];

    // GitHub renders diffs inside elements with .file or .js-diff-progressive-container
    const fileNodes = document.querySelectorAll(".file, .js-diff-progressive-container > .file-header + div");
    
    // If no .file elements found, try alternative selectors
    if (fileNodes.length === 0) {
        // Try finding diff containers
        const diffContainers = document.querySelectorAll("[data-path], .file-header");
        console.log("Found diff containers:", diffContainers.length);
    }

    fileNodes.forEach((fileNode) => {
        const fileName = fileNode.querySelector(".file-info")?.innerText.trim() || "unknown";

        const hunks = [];
        const diffTables = fileNode.querySelectorAll("table.diff-table");

        diffTables.forEach((table) => {
            const lines = [];

            const rows = table.querySelectorAll("tr");
            rows.forEach((row) => {
                const type = detectLineType(row);

                if (!type) return;

                const lineContent = row.querySelector(".blob-code")?.innerText || "";

                lines.push({
                    type,               // "added", "removed", "context"
                    content: lineContent,
                    suspicious: detectSuspiciousPattern(lineContent)
                });
            });

            hunks.push({ lines });
        });

        files.push({
            fileName,
            hunks
        });
    });

    return files;
}

/**
 * Detect whether a row is added/removed/context
 */
function detectLineType(row) {
    if (row.classList.contains("blob-num-addition")) return null; // skip line number cell
    if (row.classList.contains("blob-num-deletion")) return null;

    if (row.querySelector(".blob-code-addition")) return "added";
    if (row.querySelector(".blob-code-deletion")) return "removed";
    if (row.querySelector(".blob-code-context")) return "context";

    return null;
}

/**
 * Very basic heuristics for suspicious lines
 * (Your AI layer will later improve this)
 */
function detectSuspiciousPattern(line) {
    const patterns = [
        /==/g,              // comparison issues
        /!=/g,
        /<=/g,
        />=/g,
        /\b0\b/g,          // boundary values
        /\b1\b/g,
        /\bnull\b/gi,
        /\bundefined\b/gi,
        /console\.log/gi
    ];

    return patterns.some((p) => p.test(line));
}

