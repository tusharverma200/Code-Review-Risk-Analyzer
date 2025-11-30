// options/options.js

// Load saved API key when page loads
document.addEventListener('DOMContentLoaded', async () => {
    try {
        const result = await chrome.storage.local.get(['geminiApiKey']);
        if (result.geminiApiKey) {
            document.getElementById('api-key').value = result.geminiApiKey;
        }
    } catch (err) {
        console.error('Error loading settings:', err);
        showStatus('Error loading settings', 'error');
    }

    // Toggle password visibility
    const togglePassword = document.getElementById('toggle-password');
    const apiKeyInput = document.getElementById('api-key');
    
    togglePassword.addEventListener('click', () => {
        if (apiKeyInput.type === 'password') {
            apiKeyInput.type = 'text';
            togglePassword.textContent = 'Hide key';
        } else {
            apiKeyInput.type = 'password';
            togglePassword.textContent = 'Show key';
        }
    });

    // Handle form submission
    document.getElementById('settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await saveSettings();
    });

    // Handle test button
    document.getElementById('test-key').addEventListener('click', async () => {
        await testApiKey();
    });
});

async function saveSettings() {
    const apiKey = document.getElementById('api-key').value.trim();
    
    if (!apiKey) {
        showStatus('Please enter an API key', 'error');
        return;
    }

    try {
        await chrome.storage.local.set({ geminiApiKey: apiKey });
        showStatus('Settings saved successfully!', 'success');
    } catch (err) {
        console.error('Error saving settings:', err);
        showStatus('Error saving settings: ' + err.message, 'error');
    }
}

async function testApiKey() {
    const apiKey = document.getElementById('api-key').value.trim();
    
    if (!apiKey) {
        showStatus('Please enter an API key first', 'error');
        return;
    }

    showStatus('Testing API key...', 'success');
    
    try {
        // Test the API key with a simple request
        const testUrl = `https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
        const response = await fetch(testUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: 'Say "test" if you can read this.' }]
                }]
            })
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            const errorMsg = errorData.error?.message || `HTTP ${response.status}`;
            showStatus(`API key test failed: ${errorMsg}`, 'error');
            return;
        }

        const data = await response.json();
        if (data.candidates && data.candidates[0]) {
            showStatus('API key is valid and working!', 'success');
            // Auto-save if test succeeds
            await chrome.storage.local.set({ geminiApiKey: apiKey });
        } else {
            showStatus('API key test failed: Invalid response', 'error');
        }
    } catch (err) {
        console.error('Error testing API key:', err);
        showStatus('Error testing API key: ' + err.message, 'error');
    }
}

function showStatus(message, type) {
    const statusEl = document.getElementById('status');
    statusEl.textContent = message;
    statusEl.className = `status ${type} show`;
    
    // Hide after 5 seconds for success messages
    if (type === 'success') {
        setTimeout(() => {
            statusEl.classList.remove('show');
        }, 5000);
    }
}

