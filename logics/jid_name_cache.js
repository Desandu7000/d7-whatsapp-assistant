import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as log from './logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cacheFilePath = path.join(__dirname, '..', 'memory', 'jid_to_name.json');
const lidToJidFilePath = path.join(__dirname, '..', 'memory', 'lid_to_jid.json');

let jidToNameCache = {};
let lidToJidCache = {};

// Load cache from disk
function loadCache() {
    try {
        if (fs.existsSync(cacheFilePath)) {
            const data = fs.readFileSync(cacheFilePath, 'utf8');
            jidToNameCache = JSON.parse(data);
        }
        if (fs.existsSync(lidToJidFilePath)) {
            const data = fs.readFileSync(lidToJidFilePath, 'utf8');
            lidToJidCache = JSON.parse(data);
        }
    } catch (e) {
        console.error('⚠️ [jid_name_cache] Failed to load JID/LID cache:', e);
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

function saveLidCache() {
    try {
        fs.writeFileSync(lidToJidFilePath, JSON.stringify(lidToJidCache, null, 2), 'utf8');
    } catch (e) {
        console.error('⚠️ [jid_name_cache] Failed to save LID cache:', e);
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
    const cleanJid = jid.split('@')[0];
    
    if (jidToNameCache[cleanJid] !== pushName) {
        jidToNameCache[cleanJid] = pushName;
        saveCache();
        log.memory('cache_name', jid, `Mapped JID/GID to name: "${pushName}"`);
    }
}

/**
 * Caches a mapping from a LID to a phone JID.
 * @param {string} lid The LID JID
 * @param {string} jid The phone JID
 */
export function cacheLidToJid(lid, jid) {
    if (!lid || !jid) return;
    const cleanLid = lid.split('@')[0];
    const cleanJid = jid.split('@')[0];
    
    if (lidToJidCache[cleanLid] !== cleanJid) {
        lidToJidCache[cleanLid] = cleanJid;
        saveLidCache();
        log.memory('cache_lid', lid, `Mapped LID to JID: "${cleanJid}"`);
    }
}

/**
 * Resolves a LID to a phone JID.
 * @param {string} lid The LID JID
 * @returns {string|null} The resolved phone JID or null
 */
export function resolveLidToJid(lid) {
    if (!lid) return null;
    const cleanLid = lid.split('@')[0];
    const cleanJid = lidToJidCache[cleanLid];
    return cleanJid ? `${cleanJid}@s.whatsapp.net` : null;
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
        
        // Determine correct suffix depending on original domain
        let suffix = '@s.whatsapp.net';
        if (jid.endsWith('@lid')) {
            suffix = '@lid';
        } else if (jid.endsWith('@g.us') || cleanJid.includes('-') || cleanJid.length > 15) {
            suffix = '@g.us';
        }
        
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


