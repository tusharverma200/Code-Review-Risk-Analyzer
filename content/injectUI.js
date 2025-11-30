// content/injectUI.js

/**
 * This script is injected into GitHub PR pages.
 * Its job:
 * 1. Detect when a PR page is loaded or changed (GitHub uses PJAX navigation).
 * 2. Insert the sidebar UI (sidebar.html) into the DOM.
 * 3. Listen for analyze requests from the background service.
 * 4. Send extracted diff text to analyzeDiff.js.
 */

// Dynamic import helper - loads modules using chrome.runtime.getURL
let analyzeDiffModule = null;

async function loadAnalyzeDiff() {
    if (!analyzeDiffModule) {
        const moduleUrl = chrome.runtime.getURL("content/analyzeDiff.js");
        analyzeDiffModule = await import(moduleUrl);
    }
    return analyzeDiffModule;
}

// Guard flag to prevent multiple simultaneous injections
let isInjecting = false;
let lastInjectionTime = 0;
const INJECTION_DEBOUNCE_MS = 1000; // Prevent injections within 1 second of each other

// Guard to prevent multiple observers
let navigationObserver = null;

// ---- 1. Observe GitHub's dynamic navigation 

// GitHub uses partial reloads via PJAX, so we need to re-inject UI after navigation
const observeGitHubNavigation = () => {
    // Prevent creating multiple observers
    if (navigationObserver) {
        return;
    }
    
    let debounceTimer = null;
    
    navigationObserver = new MutationObserver(() => {
        // Debounce the check to avoid firing too frequently
        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }
        
        debounceTimer = setTimeout(() => {
            const isPR = window.location.pathname.includes("/pull/");
            const sidebarExists = document.querySelector("#risk-scorecard-sidebar");
            const now = Date.now();
            
            // Only inject if:
            // 1. We're on a PR page
            // 2. Sidebar doesn't exist
            // 3. We're not currently injecting
            // 4. Enough time has passed since last injection
            if (isPR && !sidebarExists && !isInjecting && (now - lastInjectionTime > INJECTION_DEBOUNCE_MS)) {
                injectSidebar();
            }
        }, 300); // Wait 300ms after last mutation before checking
    });

    navigationObserver.observe(document.body, { childList: true, subtree: true });
};

// ---- 2. Inject the sidebar 

const injectSidebar = () => {
    // Check if already injected (synchronous check before async operations)
    if (document.querySelector("#risk-scorecard-sidebar")) {
        return;
    }
    
    // Prevent multiple simultaneous injections
    if (isInjecting) {
        console.log("Sidebar injection already in progress, skipping...");
        return;
    }
    
    // Set flag and timestamp
    isInjecting = true;
    lastInjectionTime = Date.now();

    fetch(chrome.runtime.getURL("ui/sidebar.html"))
        .then(res => res.text())
        .then(html => {
            const container = document.createElement("div");
            container.id = "risk-scorecard-sidebar";
            
            // Fix CSS and icon paths in HTML to use chrome.runtime.getURL
            html = html.replace(/href="[^"]*sidebar\.css"/, `href="${chrome.runtime.getURL("ui/sidebar.css")}"`);
            html = html.replace(/src="[^"]*icon\.png"/, `src="${chrome.runtime.getURL("assets/icon16.png")}"`);
            
            container.innerHTML = html;
            
            // Move close button to be direct child of container for proper positioning
            const closeBtn = container.querySelector("#risk-scorecard-close");
            const innerSidebar = container.querySelector("#risk-sidebar");
            if (closeBtn && innerSidebar && closeBtn.parentElement === innerSidebar) {
                innerSidebar.removeChild(closeBtn);
                container.insertBefore(closeBtn, innerSidebar);
            }

            // Append sidebar to body
            document.body.appendChild(container);

            // Load corresponding JS (only if not already loaded)
            const existingScript = document.querySelector(`script[src="${chrome.runtime.getURL("ui/sidebar.js")}"]`);
            if (!existingScript) {
                const script = document.createElement("script");
                script.src = chrome.runtime.getURL("ui/sidebar.js");
                script.onload = async () => {
                    // Automatically trigger analysis when sidebar is ready
                    setTimeout(async () => {
                        const diffText = extractGitHubDiff();
                        if (diffText) {
                            try {
                                const module = await loadAnalyzeDiff();
                                const analysis = await module.analyzeDiff(diffText);
                                window.dispatchEvent(new CustomEvent("RISK_ANALYSIS_RESULT", { detail: analysis }));
                            } catch (err) {
                                console.error("Analysis failed:", err);
                            }
                        }
                    }, 500);
                };
                document.body.appendChild(script);
            } else {
                // Script already loaded, just trigger analysis
                setTimeout(async () => {
                    const diffText = extractGitHubDiff();
                    if (diffText) {
                        try {
                            const module = await loadAnalyzeDiff();
                            const analysis = await module.analyzeDiff(diffText);
                            window.dispatchEvent(new CustomEvent("RISK_ANALYSIS_RESULT", { detail: analysis }));
                        } catch (err) {
                            console.error("Analysis failed:", err);
                        }
                    }
                }, 500);
            }

            console.log("Risk Scorecard UI injected.");
            isInjecting = false; // Reset flag on success
        })
        .catch(err => {
            console.error("Failed to inject sidebar:", err);
            isInjecting = false; // Reset flag on error
        });
};

// ---- 3. Listen for analysis trigger from background -------------------------

chrome.runtime.onMessage.addListener(async (msg, sender, sendResponse) => {
    if (msg.action === "RUN_RISK_ANALYSIS") {

        const diffText = extractGitHubDiff();
        if (!diffText) {
            console.warn("No diff found");
            return sendResponse({ error: "No diff found" });
        }

        try {
            // Load and use analyzeDiff module
            const module = await loadAnalyzeDiff();
            const analysis = await module.analyzeDiff(diffText);

            // Send results to sidebar UI via custom event (since sidebar is in same page context)
            window.dispatchEvent(new CustomEvent("RISK_ANALYSIS_RESULT", { detail: analysis }));

            sendResponse({ ok: true });
        } catch (err) {
            console.error("Analysis failed:", err);
            sendResponse({ error: err.message });
        }
    }
});

// ---- 3b. Listen for refresh request from sidebar UI -------------------------

// Listen for refresh button click from sidebar (which runs in page context)
window.addEventListener("RISK_ANALYSIS_REFRESH", async () => {
    const diffText = extractGitHubDiff();
    if (!diffText) {
        console.warn("No diff found for refresh");
        return;
    }

    try {
        // Load and use analyzeDiff module
        const module = await loadAnalyzeDiff();
        const analysis = await module.analyzeDiff(diffText);

        // Send results to sidebar UI via custom event
        window.dispatchEvent(new CustomEvent("RISK_ANALYSIS_RESULT", { detail: analysis }));
    } catch (err) {
        console.error("Refresh analysis failed:", err);
    }
});

// Listen for open options page request from sidebar
window.addEventListener("OPEN_OPTIONS_PAGE", () => {
    chrome.runtime.openOptionsPage();
});

// ---- 4. DOM helper – extract GitHub diff ------------------------------------

const extractGitHubDiff = () => {
    // Try multiple selectors to get diff content
    let diffText = "";
    
    // Method 1: Get all blob-code elements (most common)
    const blobCodes = document.querySelectorAll(".blob-code");
    if (blobCodes.length > 0) {
        diffText = Array.from(blobCodes)
            .map(el => el.innerText || el.textContent)
            .filter(text => text.trim().length > 0)
            .join("\n");
    }
    
    // Method 2: If no blob-code, try getting from diff tables
    if (!diffText || diffText.length < 50) {
        const diffTables = document.querySelectorAll("table.diff-table, .diff-table");
        if (diffTables.length > 0) {
            diffText = Array.from(diffTables)
                .map(table => {
                    const rows = table.querySelectorAll("tr");
                    return Array.from(rows)
                        .map(row => {
                            const codeCell = row.querySelector(".blob-code, .blob-code-addition, .blob-code-deletion");
                            return codeCell ? (codeCell.innerText || codeCell.textContent) : "";
                        })
                        .filter(text => text.trim().length > 0)
                        .join("\n");
                })
                .join("\n");
        }
    }
    
    // Method 3: Try getting raw diff from code elements
    if (!diffText || diffText.length < 50) {
        const codeElements = document.querySelectorAll("code, pre");
        if (codeElements.length > 0) {
            diffText = Array.from(codeElements)
                .map(el => el.innerText || el.textContent)
                .filter(text => text.trim().length > 0 && (text.includes("+") || text.includes("-") || text.includes("@@")))
                .join("\n");
        }
    }
    
    console.log("Extracted diff length:", diffText.length, "characters");
    if (diffText.length < 50) {
        console.warn("Diff text seems too short, might not be valid");
    }
    
    return diffText.length > 0 ? diffText : null;
};

// ---- Initialize --------------------------------------------------------------

// Check on initial load (only if sidebar doesn't exist)
if (window.location.pathname.includes("/pull/")) {
    // Use a small delay to ensure DOM is ready
    setTimeout(() => {
        if (!document.querySelector("#risk-scorecard-sidebar") && !isInjecting) {
            injectSidebar();
        }
    }, 100);
}

observeGitHubNavigation();
