// service/geminiClient.js

// This module talks to the Google Gemini API.
// It exposes a function analyzeDiffWithGemini(diffText, metadata)
// which returns an AI-generated risk analysis for the code changes.

// Using gemini-2.5-flash (newer, faster model)
const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:generateContent";

/**
 * Get the Gemini API key from extension storage
 * @returns {Promise<string|null>}
 */
async function getApiKey() {
  try {
    const result = await chrome.storage.local.get(['geminiApiKey']);
    return result.geminiApiKey || null;
  } catch (err) {
    console.error("Error getting API key from storage:", err);
    return null;
  }
}

/**
 * Calls Gemini to analyze the risk level of a PR diff or commit diff.
 *
 * @param {string} diffText - Unified diff text extracted from GitHub
 * @param {object} metadata - Optional info like repo name, file name, previous bugs, etc.
 * @returns {Promise<object>} - { riskScore, bugProneFunctions, suspiciousPatterns, explanation }
 */
export async function analyzeDiffWithGemini(diffText, metadata = {}) {
  const apiKey = await getApiKey();
  
  if (!apiKey) {
    console.warn("Gemini API key missing. Please set it in extension settings.");
    return {
      riskScore: 50,
      bugProneFunctions: [],
      suspiciousChanges: [],
      explanation: "Gemini API key not configured. Please go to extension options to set your API key. Get your key from: https://aistudio.google.com/app/apikey"
    };
  }

  const prompt = buildPrompt(diffText, metadata);

  try {
    const response = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: prompt
              }
            ]
          }
        ]
      })
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error("Gemini API error response:", response.status, errorData);
      
      let errorMessage = errorData.error?.message || response.statusText || "Unknown error";
      
      // Special handling for common errors
      if (response.status === 403) {
        if (errorMessage.includes("leaked") || errorMessage.includes("reported")) {
          errorMessage = "Your API key has been reported as leaked. Please generate a new API key at https://aistudio.google.com/app/apikey and update it in extension settings.";
        } else {
          errorMessage = "API key is invalid or has insufficient permissions. Please check your API key in extension settings.";
        }
      } else if (response.status === 401) {
        errorMessage = "API key is invalid. Please check your API key in extension settings.";
      } else if (response.status === 429) {
        errorMessage = "API quota exceeded. Please check your API usage limits.";
      }
      
      return {
        riskScore: 50,
        bugProneFunctions: [],
        suspiciousChanges: [],
        explanation: `Gemini API error: ${errorMessage}`
      };
    }

    const data = await response.json();

    // Check for API errors in response
    if (data.error) {
      console.error("Gemini API error in response:", data.error);
      return {
        riskScore: 50,
        bugProneFunctions: [],
        suspiciousChanges: [],
        explanation: `Gemini API error: ${data.error.message || "Unknown error"}`
      };
    }

    // Extract AI text result safely
    const aiText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (!aiText) {
      console.warn("Gemini API returned no text in candidates");
      return {
        riskScore: 50,
        bugProneFunctions: [],
        suspiciousChanges: [],
        explanation: "Gemini API returned empty response. Please check your API key and try again."
      };
    }

    return parseGeminiResponse(aiText);

  } catch (err) {
    console.error("Gemini API error:", err);
    return {
      riskScore: 50,
      bugProneFunctions: [],
      suspiciousChanges: [],
      explanation: `Gemini API request failed: ${err.message}`
    };
  }
}

/**
 * Build a clean and structured prompt for Gemini.
 */
function buildPrompt(diffText, metadata) {
  return `
You are an expert code reviewer and bug-risk analyst.
Analyze the following GitHub diff and generate a risk report.

Diff:
${diffText}

Metadata:
${JSON.stringify(metadata)}

Your response MUST BE A JSON OBJECT with this structure:
{
  "riskScore": number (0–100),
  "bugProneFunctions": string[],
  "suspiciousChanges": string[],
  "explanation": string
}
  `;
}

/**
 * Parse the JSON returned by Gemini safely.
 */
function parseGeminiResponse(text) {
  if (!text || text.trim().length === 0) {
    console.warn("Gemini returned empty response");
    return {
      riskScore: 0,
      bugProneFunctions: [],
      suspiciousChanges: [],
      explanation: "Gemini returned empty response."
    };
  }

  try {
    // Try to extract JSON from markdown code blocks if present
    let jsonText = text.trim();
    
    // Remove markdown code blocks (handle both ```json and ```)
    const codeBlockMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (codeBlockMatch) {
      jsonText = codeBlockMatch[1].trim();
    } else {
      // Try to find JSON object in the text
      const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        jsonText = jsonMatch[0];
      }
    }
    
    // Try to fix incomplete JSON (common when response is truncated)
    // If the JSON ends abruptly, try to close it properly
    if (jsonText && !jsonText.endsWith('}')) {
      // Count open braces
      const openBraces = (jsonText.match(/\{/g) || []).length;
      const closeBraces = (jsonText.match(/\}/g) || []).length;
      const missingBraces = openBraces - closeBraces;
      
      if (missingBraces > 0) {
        // Try to repair incomplete JSON
        let fixedJson = jsonText;
        
        // Find the last incomplete string (starts with " but doesn't end with ")
        // Look for pattern like: "property": "incomplete string...
        const incompleteStringMatch = fixedJson.match(/(.*"explanation"\s*:\s*")([^"]*)$/);
        if (incompleteStringMatch) {
          // Close the incomplete string and object
          fixedJson = incompleteStringMatch[1] + incompleteStringMatch[2] + '"';
        } else {
          // Try to find any incomplete string at the end
          const anyIncompleteString = fixedJson.match(/(.*:\s*")([^"]*)$/);
          if (anyIncompleteString) {
            fixedJson = anyIncompleteString[1] + anyIncompleteString[2] + '"';
          }
        }
        
        // Close any incomplete arrays
        const openBrackets = (fixedJson.match(/\[/g) || []).length;
        const closeBrackets = (fixedJson.match(/\]/g) || []).length;
        const missingBrackets = openBrackets - closeBrackets;
        for (let i = 0; i < missingBrackets; i++) {
          fixedJson += ']';
        }
        
        // Close the JSON object
        for (let i = 0; i < missingBraces; i++) {
          fixedJson += '}';
        }
        
        // Try parsing the fixed JSON
        try {
          const parsed = JSON.parse(fixedJson);
          // If explanation was truncated, append a note
          if (parsed.explanation && text.length > jsonText.length) {
            parsed.explanation += " [Response was truncated by API]";
          }
          return validateParsedResponse(parsed, text);
        } catch (e2) {
          // If fixing didn't work, try a simpler approach - extract what we can
          console.warn("JSON repair failed, trying fallback extraction");
        }
      }
    }
    
    const parsed = JSON.parse(jsonText);
    return validateParsedResponse(parsed, text);
    
  } catch (e) {
    console.error("Gemini returned invalid JSON:", text.substring(0, 500));
    console.error("Parse error:", e);
    
    // Try to extract what we can from the response using regex
    let extractedData = {
      riskScore: 50,
      bugProneFunctions: [],
      suspiciousChanges: [],
      explanation: ""
    };
    
    // Try to extract risk score
    const riskMatch = text.match(/"riskScore"\s*:\s*(\d+)/i) || text.match(/riskScore["\s:]*(\d+)/i);
    if (riskMatch) {
      extractedData.riskScore = parseInt(riskMatch[1]);
    }
    
    // Try to extract bugProneFunctions array
    const bugProneMatch = text.match(/"bugProneFunctions"\s*:\s*\[(.*?)\]/s);
    if (bugProneMatch) {
      const items = bugProneMatch[1].match(/"([^"]+)"/g) || [];
      extractedData.bugProneFunctions = items.map(item => item.replace(/"/g, ''));
    }
    
    // Try to extract suspiciousChanges array
    const suspiciousMatch = text.match(/"suspiciousChanges"\s*:\s*\[(.*?)\]/s);
    if (suspiciousMatch) {
      const items = suspiciousMatch[1].match(/"([^"]+)"/g) || [];
      extractedData.suspiciousChanges = items.map(item => item.replace(/"/g, ''));
    }
    
    // Try to extract explanation (handle both complete and incomplete strings)
    const explanationMatch = text.match(/"explanation"\s*:\s*"([^"]*)/i);
    if (explanationMatch) {
      extractedData.explanation = explanationMatch[1];
      // If explanation seems truncated (ends abruptly), note it
      if (text.includes('"explanation"') && !text.match(/"explanation"\s*:\s*"[^"]*"/)) {
        extractedData.explanation += " [Response was truncated]";
      }
    } else {
      // If we can't extract explanation, use the raw text (cleaned up)
      let cleanText = text.replace(/```json?/g, '').replace(/```/g, '').trim();
      if (cleanText.length > 1000) {
        cleanText = cleanText.substring(0, 1000) + "... [Truncated]";
      }
      extractedData.explanation = cleanText || "Analysis completed, but response format was invalid.";
    }
    
    return extractedData;
  }
}

/**
 * Validate and normalize the parsed response
 */
function validateParsedResponse(parsed, originalText) {
  // Validate structure
  if (typeof parsed.riskScore !== 'number') {
    parsed.riskScore = parsed.riskScore ? parseInt(parsed.riskScore) : 50;
  }
  if (!Array.isArray(parsed.bugProneFunctions)) {
    parsed.bugProneFunctions = [];
  }
  if (!Array.isArray(parsed.suspiciousChanges)) {
    parsed.suspiciousChanges = [];
  }
  if (typeof parsed.explanation !== 'string') {
    // If explanation is missing or invalid, try to extract it from original text
    parsed.explanation = parsed.explanation || originalText || "Analysis completed.";
  }
  
  return parsed;
}
