import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as log from './logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cacheFilePath = path.join(__dirname, '..', 'memory', 'jid_to_name.json');

let jidToNameCache = {};

// Load cache from disk
function loadCache() {
    try {
        if (fs.existsSync(cacheFilePath)) {
            const data = fs.readFileSync(cacheFilePath, 'utf8');
            jidToNameCache = JSON.parse(data);
        }
    } catch (e) {
        console.error('⚠️ [jid_name_cache] Failed to load JID name cache:', e);
    }
}

// Save cache to disk
function saveCache() {
    try {
        fs.writeFileSync(cacheFilePath, JSON.stringify(jidToNameCache, null, 2), 'utf8');
    } catch (e) {
        console.error('⚠️ [jid_name_cache] Failed to save JID name cache:', e);
    }
}

// Initial load
loadCache();

/**
 * Caches a JID to a pushName.
 * @param {string} jid The user's WhatsApp JID
 * @param {string} pushName The user's display name
 */
export function cacheJidName(jid, pushName) {
    if (!jid || !pushName) return;
    // Remove the trailing domain if needed, usually JIDs are like 1234@s.whatsapp.net
    const cleanJid = jid.split('@')[0];
    
    if (jidToNameCache[cleanJid] !== pushName) {
        jidToNameCache[cleanJid] = pushName;
        saveCache();
        log.memory('cache_name', jid, `Mapped JID/GID to name: "${pushName}"`);
    }
}

/**
 * Resolves a JID to a saved name, or returns the JID number if unknown.
 * @param {string} jid The user's WhatsApp JID
 * @returns {string} The resolved name or phone number
 */
export function resolveJidToName(jid) {
    if (!jid) return 'Unknown User';
    const cleanJid = jid.split('@')[0];
    return jidToNameCache[cleanJid] || cleanJid;
}

/**
 * Replaces mentions in text (like @123456) with resolved names (like @Desandu).
 * @param {string} text The incoming message text
 * @param {Array<string>} mentionedJids Array of JIDs mentioned in the message
 * @returns {string} The text with resolved mentions
 */
export function resolveMentionsInText(text, mentionedJids) {
    if (!text || !mentionedJids || mentionedJids.length === 0) return text;
    
    let resolvedText = text;
    for (const jid of mentionedJids) {
        const cleanJid = jid.split('@')[0];
        const name = resolveJidToName(jid);
        
        // WhatsApp mentions appear as @number in the raw text, we replace that with @Name (number@domain)
        const suffix = (cleanJid.includes('-') || cleanJid.length > 15) ? '@g.us' : '@s.whatsapp.net';
        const mentionRegex = new RegExp(`@${cleanJid}\\b`, 'g');
        resolvedText = resolvedText.replace(mentionRegex, `@${name} (${cleanJid}${suffix})`);
    }
    
    return resolvedText;
}

/**
 * Returns the current JID to name cache object.
 * @returns {Object} The JID to name cache map
 */
export function getJidToNameCache() {
    return jidToNameCache;
}

