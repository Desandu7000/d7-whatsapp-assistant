/**
 * Eva Dual-Stage Memory System (v1.0.0-pre1)
 * 
 * Implements:
 *   - Short-term rolling buffer per chat
 *   - Clean-text logic to filter summon/trigger keywords
 *   - Keyword retrieval-based long-term facts memory
 *   - Centralized memory clearing helper (/clear)
 */

import fs from 'fs';
import path from 'path';
import settings from '../config/settings.js';
import * as log from '../logics/logger.js';
import { resolveJidToName } from '../logics/jid_name_cache.js';

// Paths
const longTermDir = path.resolve('./memory/long_term');
const summariesDir = path.resolve('./memory/summaries');

// In-memory path cache to avoid synchronous disk directory reads on every message
const pathCache = new Map();

[longTermDir, summariesDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

/** Short‑term rolling buffer per chat (max 5 messages for better continuity) */
const shortTermBuffer = new Map(); // chatJid -> [{sender, content, timestamp}]

/** Helper to strip trigger words and system outputs to avoid loop loops */
export function cleanTextForMemory(text) {
  if (!text) return '';
  // Strip common triggers and bot name/version formats
  let clean = text.replace(/\[Eva-pre\d+\]:/gi, '');
  clean = clean.replace(/\[Eva-Beta\]:/gi, '');
  clean = clean.replace(/\b(eva\s+brown|eva|desandu|d7)\b/gi, '');
  clean = clean.replace(/\[.*?\]/g, ''); // strip system prompt notes if any
  return clean.trim();
}

export function addShortTerm(chatJid, senderName, content) {
  const cleanContent = cleanTextForMemory(content);
  if (!cleanContent) return;

  const entry = { sender: senderName, content: cleanContent, timestamp: Date.now() };
  const buf = shortTermBuffer.get(chatJid) || [];
  buf.push(entry);

  // Keep rolling buffer capped at buffer size settings to prevent memory leaks
  const cap = settings.MESSAGE_BUFFER_SIZE || 7;
  if (buf.length > cap) {
    buf.shift();
  }
  shortTermBuffer.set(chatJid, buf);
  log.memory('save_short_term', chatJid, `Saved short‑term message from ${senderName}`);
}

export function trimShortTerm(chatJid, count) {
  const buf = shortTermBuffer.get(chatJid) || [];
  if (buf.length >= count) {
    buf.splice(0, count);
    shortTermBuffer.set(chatJid, buf);
    log.memory('trim_short_term', chatJid, `Trimmed first ${count} messages from short‑term buffer`);
  }
}

export function getShortTerm(chatJid) {
  return shortTermBuffer.get(chatJid) || [];
}

export function clearShortTerm(chatJid) {
  shortTermBuffer.delete(chatJid);
  log.memory('clear_short_term', chatJid);
}

export function updateLastShortTerm(chatJid, newContent) {
  const buf = shortTermBuffer.get(chatJid) || [];
  if (buf.length > 0) {
    const cleanContent = cleanTextForMemory(newContent);
    buf[buf.length - 1].content = cleanContent;
    shortTermBuffer.set(chatJid, buf);
    log.memory('update_short_term', chatJid, `Updated last short-term message`);
  }
}

/** Finds an existing memory file by JID to maintain backward compatibility */
function findExistingFile(dir, chatJid) {
  const cacheKey = `${dir}:${chatJid}`;
  if (pathCache.has(cacheKey)) {
    return pathCache.get(cacheKey);
  }

  if (!fs.existsSync(dir)) return null;
  const cleanJid = chatJid.split('@')[0];
  const oldFormat = chatJid.replace(/[^a-zA-Z0-9_-]/g, '_') + '.json';
  const files = fs.readdirSync(dir);
  
  // Check exact old format first
  if (files.includes(oldFormat)) {
    const p = path.join(dir, oldFormat);
    pathCache.set(cacheKey, p);
    return p;
  }
  
  // Check new format containing the clean JID
  for (const file of files) {
    if (file.includes(`_${cleanJid}.json`) || file === `${cleanJid}.json`) {
      const p = path.join(dir, file);
      pathCache.set(cacheKey, p);
      return p;
    }
  }
  return null;
}

/** Generates a new human-readable file path */
function generateNewPath(dir, chatJid) {
  let name = resolveJidToName(chatJid);
  if (!name || name === 'Someone') name = 'Unknown';
  const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 25) || 'Chat';
  const cleanJid = chatJid.split('@')[0];
  return path.join(dir, `${safeName}_${cleanJid}.json`);
}

/** Long‑term memory path helper */
function getLongTermPath(chatJid) {
  const cacheKey = `${longTermDir}:${chatJid}`;
  if (pathCache.has(cacheKey)) return pathCache.get(cacheKey);

  const existing = findExistingFile(longTermDir, chatJid);
  if (existing) return existing;

  const newPath = generateNewPath(longTermDir, chatJid);
  pathCache.set(cacheKey, newPath);
  return newPath;
}

/** Summarized memory path helper */
function getSummaryPath(chatJid) {
  const cacheKey = `${summariesDir}:${chatJid}`;
  if (pathCache.has(cacheKey)) return pathCache.get(cacheKey);

  const existing = findExistingFile(summariesDir, chatJid);
  if (existing) return existing;

  const newPath = generateNewPath(summariesDir, chatJid);
  pathCache.set(cacheKey, newPath);
  return newPath;
}

export function loadLongTerm(chatJid) {
  const filePath = getLongTermPath(chatJid);
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      // Migrate old object format to array if necessary, or just return it if it's an array
      if (Array.isArray(parsed)) return parsed;
      return Object.values(parsed); // Convert old {key: val} to [val]
    } catch (e) {
      log.error(`[Memory] Failed loading long‑term memory for ${chatJid}: ${e.message}`);
    }
  }
  return [];
}

export function saveLongTerm(chatJid, data) {
  const filePath = getLongTermPath(chatJid);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    log.memory('save_long_term', chatJid, 'Saved long term data');
  } catch (e) {
    log.error(`[Memory] Failed saving long‑term memory for ${chatJid}: ${e.message}`);
  }
}

const STOP_WORDS = new Set(['the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'but', 'how', 'what', 'why', 'who', 'where', 'when', 'my', 'your', 'his', 'her', 'their', 'our', 'it', 'to', 'for', 'with', 'about', 'in', 'of', 'i', 'you', 'he', 'she', 'we', 'they', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'may', 'might', 'must']);

export function retrieveLongTerm(chatJid, query) {
  const data = loadLongTerm(chatJid);
  const words = query.toLowerCase().split(/\W+/).filter(w => w.length > 2 && !STOP_WORDS.has(w));
  const results = [];

  for (let i = 0; i < data.length; i++) {
    const valLower = data[i].toLowerCase();
    let score = 0;
    
    for (const w of words) {
        if (valLower.includes(w)) score += 1;
    }
    
    if (score > 0) {
      results.push({ factId: i + 1, value: data[i], score });
    }
  }
  
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 4).map(r => `Fact #${r.factId}: ${r.value}`);
}

export function loadSummary(chatJid) {
  const filePath = getSummaryPath(chatJid);
  if (fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch (e) {
      log.error(`[Memory] Failed loading summary for ${chatJid}: ${e.message}`);
    }
  }
  return { summary: '' };
}

export function saveSummary(chatJid, text) {
  const filePath = getSummaryPath(chatJid);
  try {
    fs.writeFileSync(filePath, JSON.stringify({ summary: text }, null, 2));
    log.memory('save_summary', chatJid, 'Saved conversation summary');
  } catch (e) {
    log.error(`[Memory] Failed saving summary for ${chatJid}: ${e.message}`);
  }
}

export function clearTempMemory(chatJid) {
  clearShortTerm(chatJid);

  const sumPath = getSummaryPath(chatJid);
  if (fs.existsSync(sumPath)) {
    try {
      fs.unlinkSync(sumPath);
      log.memory('clear_temp', chatJid, 'Cleared temporary summary memory');
    } catch (e) {
      log.error(`[Memory] Failed to delete summary file: ${e.message}`);
    }
  }
}

export function clearAllMemory(chatJid) {
  clearShortTerm(chatJid);

  const ltPath = getLongTermPath(chatJid);
  if (fs.existsSync(ltPath)) {
    try {
      fs.unlinkSync(ltPath);
    } catch {}
  }
  pathCache.delete(`${longTermDir}:${chatJid}`);

  const sumPath = getSummaryPath(chatJid);
  if (fs.existsSync(sumPath)) {
    try {
      fs.unlinkSync(sumPath);
    } catch {}
  }
  pathCache.delete(`${summariesDir}:${chatJid}`);

  log.memory('clear_all', chatJid, 'Cleared all memory (short, long, summary)');
}
