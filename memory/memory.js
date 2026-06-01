/**
 * DΞV7 Dual-Stage Memory System (v3.3)
 * 
 * Implements:
 *   - Short-term rolling buffer per chat (max 5 items)
 *   - Clean-text logic to filter summon/trigger keywords
 *   - Keyword retrieval-based long-term facts memory
 *   - Background summarization handler to keep history lightweight
 *   - Centralized memory clearing helper (/clear7)
 */

import fs from 'fs';
import path from 'path';
import * as log from '../logics/logger.js';

// Setup directories
const longTermDir = path.resolve('./memory/long_term');
const summariesDir = path.resolve('./memory/summaries');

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
  let clean = text.replace(/\[D[ΞE]V7-V[\d.]+\]:/gi, '');
  clean = clean.replace(/\[DEV-V[\d.]+\]/gi, '');
  clean = clean.replace(/\b(d[ξe]v7-v3\.2|d[ξe]v7-v3\.1|d[ξe]v7-v3|d[ξe]v7-v2|d[ξe]v7|dev7|d7|desandu|dessa|desa|desabandu)\b/gi, '');
  clean = clean.replace(/\[.*?\]/g, ''); // strip system prompt notes if any
  return clean.trim();
}

export function addShortTerm(chatJid, senderName, content) {
  const cleanContent = cleanTextForMemory(content);
  if (!cleanContent) return;

  const entry = { sender: senderName, content: cleanContent, timestamp: Date.now() };
  const buf = shortTermBuffer.get(chatJid) || [];
  buf.push(entry);

  // Keep rolling buffer capped at 10 to prevent memory leaks if summarization fails
  if (buf.length > 10) {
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

/** Long‑term memory path helper */
function getLongTermPath(chatJid) {
  const safeName = chatJid.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(longTermDir, `${safeName}.json`);
}

/** Summarized memory path helper */
function getSummaryPath(chatJid) {
  const safeName = chatJid.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(summariesDir, `${safeName}.json`);
}

export function loadLongTerm(chatJid) {
  const filePath = getLongTermPath(chatJid);
  if (fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    } catch (e) {
      log.error(`[Memory] Failed loading long‑term memory for ${chatJid}: ${e.message}`);
    }
  }
  return {};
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

export function retrieveLongTerm(chatJid, query) {
  const data = loadLongTerm(chatJid);
  const stopWords = new Set(['the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'but', 'how', 'what', 'why', 'who', 'where', 'when', 'my', 'your', 'his', 'her', 'their', 'our', 'it', 'to', 'for', 'with', 'about', 'in', 'of', 'i', 'you', 'he', 'she', 'we', 'they', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'may', 'might', 'must']);
  const words = query.toLowerCase().split(/\W+/).filter(w => w.length > 2 && !stopWords.has(w));
  const results = [];

  for (const [key, val] of Object.entries(data)) {
    const keyLower = key.toLowerCase();
    const valLower = val.toLowerCase();
    let score = 0;
    
    for (const w of words) {
        if (keyLower.includes(w)) score += 2;
        if (valLower.includes(w)) score += 1;
    }
    
    if (score > 0) {
      results.push({ key, value: val, score });
    }
  }
  
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 4).map(r => ({ key: r.key, value: r.value }));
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
  if (fs.existsSync(ltPath)) fs.unlinkSync(ltPath);

  const sumPath = getSummaryPath(chatJid);
  if (fs.existsSync(sumPath)) fs.unlinkSync(sumPath);

  log.memory('clear_all', chatJid, 'Cleared all memory (short, long, summary)');
}
