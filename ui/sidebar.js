// ui/sidebar.js

// Guard against multiple script loads
if (window.riskScorecardInitialized) {
    console.warn("Sidebar script already initialized, skipping re-initialization");
} else {
    window.riskScorecardInitialized = true;

// Wait for DOM to be ready
function getElement(id) {
    const el = document.getElementById(id);
    if (!el) {
        console.warn(`Element #${id} not found`);
    }
    return el;
}

// Listen for analysis updates coming from content script via custom event
window.addEventListener("RISK_ANALYSIS_RESULT", (event) => {
    const analysis = event.detail;
    console.log("Received analysis result:", analysis);
    
    if (!analysis) {
        console.error("Analysis result is null or undefined");
        return;
    }
    
    // Get elements when event fires (DOM should be ready by then)
    const scoreElement = getElement("risk-score");
    const bugProneList = getElement("bug-prone-list");
    const suspiciousList = getElement("suspicious-list");
    const suspiciousCountElement = getElement("suspicious-lines-count");
    const buggyCountElement = getElement("buggy-functions-count");
    
    // Ensure we have valid values
    const riskScore = typeof analysis.riskScore === 'number' ? analysis.riskScore : 0;
    const bugProneFunctions = Array.isArray(analysis.bugProneFunctions) ? analysis.bugProneFunctions : [];
    const suspiciousChanges = Array.isArray(analysis.suspiciousChanges) ? analysis.suspiciousChanges : [];
    
    renderRiskScore(riskScore, scoreElement);
    renderBugProneFunctions(bugProneFunctions, bugProneList, buggyCountElement);
    renderSuspiciousLines(suspiciousChanges, suspiciousList, suspiciousCountElement);
    
    // Display explanation if available
    if (analysis.explanation) {
        const aiResult = getElement("ai-result");
        if (aiResult) {
            // Convert markdown to HTML and render
            aiResult.innerHTML = markdownToHTML(analysis.explanation);
            
            // Show settings link if API key is missing
            const settingsLink = getElement("settings-link");
            if (settingsLink && analysis.explanation.includes("API key not configured")) {
                settingsLink.style.display = "block";
                settingsLink.onclick = (e) => {
                    e.preventDefault();
                    // Dispatch custom event that content script can listen to
                    window.dispatchEvent(new CustomEvent("OPEN_OPTIONS_PAGE"));
                };
            } else if (settingsLink) {
                settingsLink.style.display = "none";
            }
        }
    } else {
        // Show default message if no explanation
        const aiResult = getElement("ai-result");
        if (aiResult && !aiResult.textContent) {
            aiResult.textContent = "Analysis completed.";
        }
    }
});

// Render numeric risk score (0–100)
function renderRiskScore(score, scoreElement) {
    if (!scoreElement) return;
    scoreElement.textContent = score + "%";

    if (score < 30) {
        scoreElement.style.color = "green";
    } else if (score < 70) {
        scoreElement.style.color = "orange";
    } else {
        scoreElement.style.color = "red";
    }
}

// Render list of historically bug-prone functions
function renderBugProneFunctions(list, bugProneList, buggyCountElement) {
    if (!bugProneList) return;
    bugProneList.innerHTML = "";

    const count = list && Array.isArray(list) ? list.length : 0;
    
    // Update count element
    if (buggyCountElement) {
        buggyCountElement.textContent = count;
    }

    if (!list || list.length === 0) {
        bugProneList.innerHTML = "<div class='empty'>No high-risk functions detected.</div>";
        return;
    }

    list.forEach(item => {
        const row = document.createElement("div");
        row.className = "bug-item";
        const funcName = typeof item === 'string' ? item : (item.function || item);
        const timesFixed = item.timesFixed || 0;
        row.innerHTML = `
            <div class="func">${funcName}</div>
            <div class="count">${timesFixed} previous fixes</div>
        `;
        bugProneList.appendChild(row);
    });
}

// Render suspicious lines detected by heuristics + Gemini AI
function renderSuspiciousLines(lines, suspiciousList, suspiciousCountElement) {
    if (!suspiciousList) return;
    suspiciousList.innerHTML = "";

    const count = lines && Array.isArray(lines) ? lines.length : 0;
    
    // Update count element
    if (suspiciousCountElement) {
        suspiciousCountElement.textContent = count;
    }

    if (!lines || lines.length === 0) {
        suspiciousList.innerHTML = "<div class='empty'>No suspicious changes.</div>";
        return;
    }

    lines.forEach(line => {
        const row = document.createElement("div");
        row.className = "sus-item";

        // Handle both object format and string format
        const file = line.file || "unknown";
        const lineNumber = line.lineNumber || line.line || 0;
        const preview = line.preview || "";
        const reason = line.reason || String(line);

        row.innerHTML = `
            <div class="file">${file}</div>
            <div class="code">Line ${lineNumber}: <code>${escapeHTML(preview)}</code></div>
            <div class="reason">${reason}</div>
        `;

        suspiciousList.appendChild(row);
    });
}

// Utility to avoid HTML injection
function escapeHTML(text) {
    return text
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/**
 * Convert markdown-style formatting to HTML
 * Supports: **bold**, *italic*, bullet lists, numbered lists, and code blocks
 */
function markdownToHTML(text) {
    if (!text) return "";
    
    // Split into lines for processing
    const lines = text.split('\n');
    const processedLines = [];
    let inList = false;
    let listType = null; // 'ul' or 'ol'
    
    for (let i = 0; i < lines.length; i++) {
        let line = lines[i].trim();
        
        // Escape HTML first (but preserve our markers)
        line = escapeHTML(line);
        
        // Check for bullet list item
        const bulletMatch = line.match(/^[-*]\s+(.+)$/);
        if (bulletMatch) {
            if (!inList || listType !== 'ul') {
                if (inList) {
                    processedLines.push(`</${listType}>`);
                }
                processedLines.push('<ul>');
                inList = true;
                listType = 'ul';
            }
            processedLines.push(`<li>${formatInlineMarkdown(bulletMatch[1])}</li>`);
            continue;
        }
        
        // Check for numbered list item
        const numberedMatch = line.match(/^\d+\.\s+(.+)$/);
        if (numberedMatch) {
            if (!inList || listType !== 'ol') {
                if (inList) {
                    processedLines.push(`</${listType}>`);
                }
                processedLines.push('<ol>');
                inList = true;
                listType = 'ol';
            }
            processedLines.push(`<li>${formatInlineMarkdown(numberedMatch[1])}</li>`);
            continue;
        }
        
        // Close list if we were in one
        if (inList) {
            processedLines.push(`</${listType}>`);
            inList = false;
            listType = null;
        }
        
        // Process regular line
        if (line) {
            processedLines.push(`<p>${formatInlineMarkdown(line)}</p>`);
        } else {
            // Empty line - add spacing
            processedLines.push('<br>');
        }
    }
    
    // Close any open list
    if (inList) {
        processedLines.push(`</${listType}>`);
    }
    
    return processedLines.join('');
}

/**
 * Format inline markdown (bold, italic, code) within a line
 */
function formatInlineMarkdown(text) {
    // First, protect already processed bold text
    const boldPlaceholders = [];
    let boldIndex = 0;
    text = text.replace(/\*\*([^*]+)\*\*/g, (match, content) => {
        const placeholder = `__BOLD_${boldIndex}__`;
        boldPlaceholders.push(`<strong>${content}</strong>`);
        boldIndex++;
        return placeholder;
    });
    
    // Convert *italic* to <em> (single asterisks not part of **)
    text = text.replace(/\*([^*\n]+?)\*/g, '<em>$1</em>');
    
    // Restore bold text
    boldPlaceholders.forEach((replacement, index) => {
        text = text.replace(`__BOLD_${index}__`, replacement);
    });
    
    // Convert inline code `code` to <code>
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
    
    return text;
}

// Allow manual re-analysis
// Since sidebar.js runs in page context, we dispatch a custom event
// that the content script (injectUI.js) will listen to
document.addEventListener("DOMContentLoaded", () => {
    const refreshBtn = getElement("refresh-analysis");
    const closeBtn = getElement("risk-scorecard-close");
    
    if (refreshBtn) {
        refreshBtn.addEventListener("click", () => {
            window.dispatchEvent(new CustomEvent("RISK_ANALYSIS_REFRESH"));
        });
    }

    // Close button functionality
    if (closeBtn) {
        closeBtn.addEventListener("click", () => {
            const sidebarContainer = document.getElementById("risk-scorecard-sidebar");
            if (sidebarContainer) {
                sidebarContainer.style.display = "none";
            }
        });
    }
});

// Also try to set up immediately if DOM is already ready
setTimeout(() => {
    const refreshBtn = getElement("refresh-analysis");
    const closeBtn = getElement("risk-scorecard-close");
    
    if (refreshBtn && !refreshBtn.hasAttribute("data-listener-attached")) {
        refreshBtn.setAttribute("data-listener-attached", "true");
        refreshBtn.addEventListener("click", () => {
            window.dispatchEvent(new CustomEvent("RISK_ANALYSIS_REFRESH"));
        });
    }

    if (closeBtn && !closeBtn.hasAttribute("data-listener-attached")) {
        closeBtn.setAttribute("data-listener-attached", "true");
        closeBtn.addEventListener("click", () => {
            const sidebarContainer = document.getElementById("risk-scorecard-sidebar");
            if (sidebarContainer) {
                sidebarContainer.style.display = "none";
            }
        });
    }
}, 100);

} // End of initialization guard
