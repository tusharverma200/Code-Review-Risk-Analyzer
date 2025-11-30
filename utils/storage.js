// utils/storage.js

/**
 * A small wrapper around chrome.storage.local
 * Provides: get, set, remove, clear, and namespaced keys.
 */

const Storage = {
    /**
     * Save a key-value pair into chrome.storage.local
     * @param {string} key 
     * @param {any} value 
     */
    async set(key, value) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.set({ [key]: value }, () => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(true);
        });
      });
    },
  
    /**
     * Retrieve a value by key
     * @param {string} key 
     */
    async get(key) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.get([key], (result) => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(result[key]);
        });
      });
    },
  
    /**
     * Store multiple key-value pairs at once.
     * @param {Object} obj
     */
    async setAll(obj) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.set(obj, () => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(true);
        });
      });
    },
  
    /**
     * Get multiple keys at once.
     * @param {string[]} keys
     */
    async getAll(keys) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.get(keys, (result) => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(result);
        });
      });
    },
  
    /**
     * Remove a key from storage
     * @param {string|string[]} key 
     */
    async remove(key) {
      return new Promise((resolve, reject) => {
        chrome.storage.local.remove(key, () => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(true);
        });
      });
    },
  
    /**
     * Clear everything stored by the extension.
     */
    async clear() {
      return new Promise((resolve, reject) => {
        chrome.storage.local.clear(() => {
          if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
          else resolve(true);
        });
      });
    }
  };
  
  export default Storage;
  