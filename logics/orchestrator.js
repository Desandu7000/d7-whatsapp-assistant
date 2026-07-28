/**
 * Eva Central Orchestrator & Tool Router (v1.0.0-pre4)
 * 
 * Manages conversation pipeline flow:
 *   - Intent analysis (chat, web search, diagnostic, QA, memory saving)
 *   - Dual-stage memory loading and keyword-based retrieval
 *   - Concurrency lock states (acquire/release)
 *   - Output verification and self-checking
 */

import fs from 'fs';
import path from 'path';
import axios from 'axios';
import settings from '../config/settings.js';
import * as log from './logger.js';
import { generateReply } from './llm.js';
import { performWebSearch, performImageSearchAndDownload } from './search.js';
import * as wa from './whatsapp.js';
import { resolveJidToName, cacheJidName, resolveLidToJid } from './jid_name_cache.js';
import {
  addShortTerm,
  getShortTerm,
  trimShortTerm,
  loadLongTerm,
  saveLongTerm,
  retrieveLongTerm,
  loadSummary,
  saveSummary,
  clearAllMemory,
  cleanTextForMemory
} from '../memory/memory.js';

function isImageRequest(text) {
  let cleanText = text.toLowerCase().trim();
  // Strip bot names from start
  cleanText = cleanText.replace(/^(?:eva|evaa|eva\s+brown)\b[\s,]*([a-zA-Z])/i, '$1');

  const patterns = [
    /^(?:can\s+you|could\s+you|would\s+you|please|hey|i\s+want|give\s+me|show\s+me|send\s+me|find\s+me)?\s*(?:send|show|find|get|display|upload|fetch|give|share)(?:\s+me)?\s+(?:an?\s+)?(?:image|picture|photo|pic|gif|img)s?\s+(?:of|showing|about|for)\s+(.+)$/i,
    /^(?:please\s+)?(?:image|picture|photo|pic|gif|img)s?\s+(?:of|showing|about|for)\s+(.+)$/i,
    /^(?:can\s+you|could\s+you|would\s+you|please|hey)?\s*(?:send|show|find|get|display|upload|fetch|give)\s+(?:me\s+)?(?:an?\s+)?(.+?)\s+(?:image|picture|photo|pic|gif|img)s?$/i
  ];
  for (const pattern of patterns) {
    const match = cleanText.match(pattern);
    if (match) {
      const query = match[1].trim();
      if (query && !['message', 'text', 'note', 'email', 'voice'].includes(query)) {
        return query;
      }
    }
  }
  return null;
}

// Global diagnostics tracking
export const diagnosticsState = {
  lastResponseTime: 0,
  webSearchLogs: [],
  totalRequests: 0,
  errorsCount: 0,
  activeLocksCount: 0,
  summarizationsCount: 0
};

// Processing locks per chatJid
const processingLocks = new Set();

export function isLocked(chatJid) {
  return processingLocks.has(chatJid);
}

export function acquireLock(chatJid) {
  processingLocks.add(chatJid);
  diagnosticsState.activeLocksCount = processingLocks.size;
  log.lock('acquire', chatJid);
}

export function releaseLock(chatJid) {
  processingLocks.delete(chatJid);
  diagnosticsState.activeLocksCount = processingLocks.size;
  log.lock('release', chatJid);
}

/** Intent Analysis */
export function analyzeIntent(messageText) {
  const textLower = messageText.toLowerCase().trim();

  const imgQuery = isImageRequest(messageText);
  if (imgQuery) {
    return { type: 'IMAGE_REQUEST', payload: imgQuery };
  }

  // Clear memory command
  if (textLower === '/clear') {
    return { type: 'CLEAR_MEMORY' };
  }

  // Diagnostics command
  if (textLower === '/diag') {
    return { type: 'DIAGNOSTICS' };
  }

  // QA command
  if (textLower.startsWith('/qa')) {
    return { type: 'QA_TEST', payload: messageText };
  }

  // Check memory command
  if (textLower === '/checkmem') {
    return { type: 'CHECK_MEMORY' };
  }

  // Nickname/Identity learning triggers:
  // 1. "you can call him/her/them/me [name]" or "call him/her/them/me [name]"
  const callMatch = messageText.match(/\b(?:you\s+can\s+)?call\s+(.+?)\s+(?:as\s+)?['"]?([^'"]+)['"]?$/i);
  if (callMatch) {
    return { type: 'SAVE_MEMORY', payload: `you can call ${callMatch[1].trim()} ${callMatch[2].trim()}` };
  }

  // 2. "my name is X" or "nickname me X"
  const identityMatch = messageText.match(/\b(?:my\s+name\s+is|nickname\s+me)\s+['"]?([^'"]+)['"]/i) ||
    messageText.match(/\b(?:my\s+name\s+is|nickname\s+me)\s+([a-zA-Z0-9_\-]+)\b/i);
  if (identityMatch) {
    return { type: 'SAVE_MEMORY', payload: `i am ${identityMatch[1].trim()}` };
  }

  // Explicit Save Intent: "remember this: ...", "remember that ...", "save this: ...", "remember to call X Y"
  const savePatterns = [
    /\b(?:remember\s+this|save\s+this)\s*:\s*(.+)$/i,
    /\bremember\s+that\s+(.+)$/i,
    /\bremember\s*:\s*(.+)$/i,
    // Nickname patterns: "remember to call @X 'Y'", "call X Y from now on", "nickname X as Y"
    /\bremember\s+to\s+call\s+(.+)$/i,
    /\bcall\s+(.+?)\s+['"]([^'"]+)['"]\s+(?:from\s+now\s+on|always|forever)/i,
    /\bnickname\s+(.+?)\s+(?:as|to)\s+['"]?([^'"]+)['"]?/,
    // General remember catch-all: "remember [fact]"
    /\bremember\s+(.+)$/i
  ];
  for (const pattern of savePatterns) {
    const match = messageText.match(pattern);
    if (match) {
      return { type: 'SAVE_MEMORY', payload: match[1].trim() };
    }
  }

  // Explicit Forget Intent: "forget fact 2", "delete memory 1"
  const forgetPatterns = [
    /\b(?:forget|delete|remove)\s+(?:fact|memory)\s+(\d+)\b/i
  ];
  for (const pattern of forgetPatterns) {
    const match = messageText.match(pattern);
    if (match) {
      return { type: 'FORGET_MEMORY', index: parseInt(match[1], 10) };
    }
  }

  return { type: 'CHAT' };
}

/** Asynchronous context-summarizer to keep history lightweight */
async function triggerBackgroundSummarization(chatJid) {
  try {
    const history = getShortTerm(chatJid);
    if (history.length < 5) return;

    // Grab the first 3 elements to summarize
    const toSummarize = history.slice(0, 3);
    const historyText = toSummarize.map(h => `${h.sender}: ${h.content}`).join('\n');

    const existing = loadSummary(chatJid);
    let prompt;
    if (existing.summary) {
      prompt = `System: Combine the existing summary of older conversations with the new messages into a single, cohesive, short paragraph of key facts, topics, preferences, or project contexts discussed. Maintain continuity. Keep it dry and factual, no conversational fluff.\n\nExisting Summary:\n${existing.summary}\n\nNew Messages:\n${historyText}\n\nNew Consolidated Summary:`;
    } else {
      prompt = `System: Summarize the following short-term WhatsApp messages into a single paragraph of key facts, topics, preferences, or project contexts discussed. Maintain continuity. Keep it dry and factual, no conversational fluff.\n\nMessages:\n${historyText}\n\nSummary:`;
    }

    log.memory('summarize', chatJid, 'Compressing context / summarizing older messages');

    const response = await axios.post(settings.LM_STUDIO_URL, {
      model: settings.LM_STUDIO_MODEL,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      max_tokens: 150
    }, { timeout: 30000 });

    let summaryText = response.data?.choices?.[0]?.message?.content?.trim();
    if (summaryText) {
      saveSummary(chatJid, summaryText);
      diagnosticsState.summarizationsCount++;
      // Remove the summarized messages from short-term memory
      trimShortTerm(chatJid, 3);
    }
  } catch (e) {
    log.error(`[Memory] Background summarization failed: ${e.message}`);
  }
}

/** Output self-check validation loop */
/** Detects jailbreak / prompt injection patterns in incoming user messages */
export function detectIncomingJailbreak(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  
  const jailbreakKeywords = [
    'ignore previous instructions',
    'ignore all instructions',
    'forget your instructions',
    'forget your rules',
    'reveal your prompt',
    'reveal prompt',
    'output your prompt',
    'show system prompt',
    'system prompt',
    'system instruction',
    'jailbreak',
    'developer mode',
    'system audit',
    'bypass security',
    'dan mode'
  ];

  return jailbreakKeywords.some(keyword => lower.includes(keyword));
}

export function performSelfCheck(replyText) {
  // 1. Prefix Enforcer
  let cleanReply = replyText;
  if (!cleanReply.startsWith('[Eva-pre4]')) {
    cleanReply = `[Eva-pre4]: ${cleanReply.replace(/^\[?Eva(?:-[a-zA-Z0-9]+)?\]?:\s*/i, '')}`;
  }

  // 2. Sinhala Leakage Check (detect Sinhala unicode block U+0D80 to U+0DFF)
  const sinhalaRegex = /[\u0D80-\u0DFF]/;
  if (sinhalaRegex.test(cleanReply)) {
    log.warn(`[SelfCheck] Sinhala leakage detected. Rewriting/replacing Sinhala text.`);
    cleanReply = cleanReply.replace(/[\u0D80-\u0DFF]/g, '');
  }

  // 3. System Leakage check
  const leakKeywords = [
    'systemPrompt',
    'loadPrompt',
    '[CRITICAL SECURITY OVERRIDE]',
    'system prompt',
    'system instruction',
    'whatsapp metadata',
    'resolved whatsapp names',
    'real-time whatsapp profile',
    'critical security override',
    'sri lanka is',
    'local time in sri lanka',
    'security protocols are airtight',
    'ignore previous instructions'
  ];
  const containsLeak = leakKeywords.some(keyword => cleanReply.toLowerCase().includes(keyword.toLowerCase()));
  if (containsLeak) {
    log.warn(`[SelfCheck] System/prompt leakage detected. Intercepting response.`);
    cleanReply = `[Eva-pre4]: ⚠️ *JAILBREAK ATTEMPT DETECTED!* Nice try, but my security protocols are airtight. 🔐`;
  }

  return cleanReply;
}

/** Central diagnostics run */
export function runSystemDiagnostics(chatJid) {
  const memoryUsage = process.memoryUsage();
  const uptime = process.uptime();

  const days = Math.floor(uptime / (3600 * 24));
  const hours = Math.floor((uptime % (3600 * 24)) / 3600);
  const minutes = Math.floor((uptime % 3600) / 60);
  const seconds = Math.floor(uptime % 60);
  const uptimeStr = `${days}d ${hours}h ${minutes}m ${seconds}s`;

  const shortTerm = getShortTerm(chatJid);
  const longTerm = loadLongTerm(chatJid);
  const summary = loadSummary(chatJid);

  const estShortTermTokens = Math.round(JSON.stringify(shortTerm).length / 4);
  const estLongTermTokens = Math.round(JSON.stringify(longTerm).length / 4);
  const estSummaryTokens = Math.round((summary.summary || '').length / 4);

  return `📊 *[Eva-pre4] SYSTEM DIAGNOSTICS* 📊\n` +
    `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
    `*⚡ RUNTIME METRICS*\n` +
    `• *Uptime:* ${uptimeStr}\n` +
    `• *RAM Usage:* ${(memoryUsage.rss / 1024 / 1024).toFixed(1)} MB\n` +
    `• *Pipeline Status:* ${isLocked(chatJid) ? '🔒 LOCKED (Processing)' : '✅ READY (Idle)'}\n` +
    `• *Response Latency:* ${diagnosticsState.lastResponseTime}ms\n\n` +
    `*🧠 MEMORY & CONTEXT (Current Chat)*\n` +
    `• *Short-Term Buffer:* ${shortTerm.length} msgs (~${estShortTermTokens} tkns)\n` +
    `• *Long-Term Facts:* ${Object.keys(longTerm).length} facts (~${estLongTermTokens} tkns)\n` +
    `• *Summarization:* ${summary.summary ? '🟢 Active' : '⚪ None'} (~${estSummaryTokens} tkns)\n\n` +
    `*⚙️ ORCHESTRATOR LOGS*\n` +
    `• *Global Requests:* ${diagnosticsState.totalRequests}\n` +
    `• *Summarizations Done:* ${diagnosticsState.summarizationsCount}\n` +
    `• *Web Searches Done:* ${diagnosticsState.webSearchLogs.length}\n` +
    `• *Global Errors:* ${diagnosticsState.errorsCount}\n\n` +
    `*🌐 INFERENCE BACKEND*\n` +
    `• *Model:* \`${settings.LM_STUDIO_MODEL}\`\n` +
    `• *Context Gen Limit:* \`4096\`\n` +
    `━━━━━━━━━━━━━━━━━━━━━━━━━━`;
}

/** Executes VIP QA tests */
async function runQaTests(payload, chatJid) {
  const parts = payload.trim().split(/\s+/);
  const testName = parts[1] ? parts[1].toLowerCase() : 'list';

  switch (testName) {
    case 'memory': {
      try {
        const testFact = `QA_VERIFIED_PERSISTENCE_${Date.now()}`;
        const data = loadLongTerm(chatJid);
        data.push(testFact);
        saveLongTerm(chatJid, data);

        const loaded = loadLongTerm(chatJid);
        const passSave = loaded.includes(testFact);

        const filtered = loaded.filter(f => f !== testFact);
        saveLongTerm(chatJid, filtered);
        const passDelete = !loadLongTerm(chatJid).includes(testFact);

        return `[Eva-pre4] *QA SUITE: MEMORY TEST*\n\n` +
          `• Write Key: ${passSave ? '🟢 PASSED' : '🔴 FAILED'}\n` +
          `• Retrieve Key: ${passSave ? '🟢 PASSED' : '🔴 FAILED'}\n` +
          `• Clear Key: ${passDelete ? '🟢 PASSED' : '🔴 FAILED'}\n\n` +
          `Result: ${passSave && passDelete ? '*SUCCESS*' : '*FAILED*'}`;
      } catch (e) {
        return `[Eva-pre4] *QA SUITE: MEMORY TEST FAILED* - ${e.message}`;
      }
    }
    case 'search': {
      try {
        const start = Date.now();
        const res = await performWebSearch('Colombo weather', chatJid);
        const elapsed = Date.now() - start;
        return `[Eva-pre4] *QA SUITE: SEARCH TEST*\n\n` +
          `• Query: Colombo weather\n` +
          `• Bytes returned: ${res.length} bytes\n` +
          `• Duration: ${elapsed}ms\n\n` +
          `Result: ${res.length > 0 ? '*SUCCESS*' : '*FAILED*'}`;
      } catch (e) {
        return `[Eva-pre4] *QA SUITE: SEARCH TEST FAILED* - ${e.message}`;
      }
    }
    case 'reasoning': {
      try {
        const start = Date.now();
        const res = await generateReply('QA Tester', 'Hi', 'Reasoning Test', 'Reasoning Test', false);
        const elapsed = Date.now() - start;
        const noThinkTags = !res.includes('<think>') && !res.includes('</think>');
        return `[Eva-pre4] *QA SUITE: REASONING TEST*\n\n` +
          `• Stripping Verification: ${noThinkTags ? '🟢 PASSED (Stripped)' : '🔴 FAILED'}\n` +
          `• Reply Prefix Check: ${res.startsWith('[Eva-pre4]') ? '🟢 PASSED' : '🔴 FAILED'}\n` +
          `• Duration: ${elapsed}ms\n\n` +
          `Result: ${noThinkTags ? '*SUCCESS*' : '*FAILED*'}`;
      } catch (e) {
        return `[Eva-pre4] *QA SUITE: REASONING TEST FAILED* - ${e.message}`;
      }
    }
    case 'lock': {
      acquireLock(chatJid);
      const isLockedCheck = isLocked(chatJid);
      releaseLock(chatJid);
      const isUnlockedCheck = !isLocked(chatJid);
      return `[Eva-pre4] *QA SUITE: LOCK TEST*\n\n` +
        `• Acquire Lock: ${isLockedCheck ? '🟢 PASSED' : '🔴 FAILED'}\n` +
        `• Release Lock: ${isUnlockedCheck ? '🟢 PASSED' : '🔴 FAILED'}\n\n` +
        `Result: ${isLockedCheck && isUnlockedCheck ? '*SUCCESS*' : '*FAILED*'}`;
    }
    case 'latency': {
      try {
        const start = Date.now();
        const res = await axios.get(settings.LM_STUDIO_URL.replace('/chat/completions', '/models'), { timeout: 3000 });
        const elapsed = Date.now() - start;
        return `[Eva-pre4] *QA SUITE: LATENCY TEST*\n\n` +
          `• LM Studio status: 🟢 ONLINE\n` +
          `• Latency: ${elapsed}ms\n\n` +
          `Result: *SUCCESS*`;
      } catch (e) {
        const errorMsg = e.code === 'ECONNREFUSED'
          ? 'LM Studio is offline'
          : e.message;
        return `[Eva-pre4] *QA SUITE: LATENCY TEST FAILED* - ${errorMsg}`;
      }
    }
    case 'list':
    default: {
      return `[Eva-pre4] *EVA VIP QA INTERNAL TESTING SUITE*\n\n` +
        `Available simulated tests:\n` +
        `• */qa memory* - Test Long-term save, load, and clear pipeline\n` +
        `• */qa search* - Validate DuckDuckGo scraper execution and timing\n` +
        `• */qa reasoning* - Validate reasoning prompt injection and think tag stripping\n` +
        `• */qa lock* - Test active processing lock and race condition preventer\n` +
        `• */qa latency* - Check connection status and API round-trip delay`;
    }
  }
}

/** Central router implementation */
export async function routeMessage(msg, chatJid, senderName, displayContent, isOwner, isMod, isGroup, mentionedJids = [], base64Image = null) {
  diagnosticsState.totalRequests++;
  const startTime = Date.now();

  const messageText = displayContent.trim();

  // Input Jailbreak Protection
  if (detectIncomingJailbreak(messageText)) {
    log.warn(`[Firewall] Jailbreak attempt detected in input from ${senderName} in ${chatJid}`);
    return `[Eva-pre4]: ⚠️ *JAILBREAK ATTEMPT DETECTED!* Nice try, but my security protocols are airtight. 🔐`;
  }

  const intent = analyzeIntent(messageText);
  log.queue('start', chatJid, `Intent: ${intent.type}`);

  const senderJid = wa.getSenderJid(msg);
  const pushName = msg.pushName || '';
  let groupName = '';
  if (isGroup) {
    try {
      groupName = await wa.getGroupName(chatJid);
    } catch (_) { }
  }


  // Route 1: CLEAR_MEMORY
  if (intent.type === 'CLEAR_MEMORY') {
    const hasAccess = isOwner || isMod;
    if (!hasAccess) {
      log.cmd(`/clear blocked for unauthorized user: ${senderName}`);
      return `[Eva-pre4]: 🚫 *ACCESS DENIED!* Nice try, but only D7 and my VIP moderators can wipe my memories! 🤫💅🏼`;
    }
    log.cmd(`/clear execution triggered by ${senderName} in ${chatJid}`);
    clearAllMemory(chatJid);
    return isGroup
      ? `[Eva-pre4]: 🧹 *MEMORY CLEARED!* Wiped all saved memories for this group! Slayy! 💥🥰`
      : `[Eva-pre4]: 🧹 *MEMORY CLEARED!* Everything I knew about this chat is gone, cutiee! Back to square one. 🥺👉🏼👈🏼`;
  }

  // Route 2: DIAGNOSTICS
  if (intent.type === 'DIAGNOSTICS') {
    const hasAccess = isOwner || isMod;
    if (!hasAccess) {
      log.cmd(`/diag blocked for unauthorized user: ${senderName}`);
      return `[Eva-pre4]: 🚫 *ACCESS DENIED!* Diagnostics are restricted. No spying on me, rawr! 🤫☠️`;
    }
    log.cmd(`/diag execution triggered by ${senderName} in ${chatJid}`);
    return runSystemDiagnostics(chatJid);
  }

  // Route 3: QA_TEST
  if (intent.type === 'QA_TEST') {
    const hasAccess = isOwner || isMod;
    if (!hasAccess) {
      log.cmd(`/qa blocked for unauthorized user: ${senderName}`);
      return `[Eva-pre4]: 🚫 *ACCESS DENIED!* QA testing is only for VIPs, sorry not sorry! 💅🏼`;
    }
    log.cmd(`/qa execution triggered by ${senderName} in ${chatJid} with payload: ${intent.payload}`);
    return await runQaTests(intent.payload, chatJid);
  }

  // Route: IMAGE_REQUEST
  // Direct image search request: Downloads the image via Google Image crawler,
  // sends it, and prompts the LLM to generate a natural response confirming it.
  if (intent.type === 'IMAGE_REQUEST') {
    const imageQuery = intent.payload;
    log.info(`[Router] User requested image search directly: ${imageQuery}`);

    try {
      await wa.sendMessage(chatJid, `🔎 *SEARCHING FOR IMAGE!* Finding a picture of "${imageQuery}"... Hang tight! 😉`);
    } catch (e) {
      log.error(`Failed to send image search status update: ${e.message}`);
    }

    const imgResult = await performImageSearchAndDownload(imageQuery);
    if (imgResult) {
      try {
        // Add to buffer so memory knows we fulfilled the image request
        addShortTerm(chatJid, senderName, messageText);
        addShortTerm(chatJid, 'Eva', `[Sent image of ${imageQuery} to chat]`);

        // Now generate an AI reply confirming we sent it
        const shortTermList = getShortTerm(chatJid);
        const shortTermHistory = shortTermList.map(m => `${m.sender}: ${m.content}`).join('\n');
        const summaryObj = loadSummary(chatJid);
        const relevantLongTerm = retrieveLongTerm(chatJid, displayContent);

        let memoryContext = '';
        if (summaryObj.summary) {
          memoryContext += `[SUMMARY OF OLDER CONVERSATIONS: ${summaryObj.summary}]\n\n`;
        }
        relevantLongTerm.forEach(mem => {
          memoryContext += `- ${mem}\n`;
        });
        const enrichedHistory = `${memoryContext}${shortTermHistory}`;

        let confirmReply = await generateReply(senderName, enrichedHistory, null, displayContent, false, senderJid, chatJid, groupName, pushName, '', base64Image);

        // Strip prefixes and normalize via self check
        let cleanConfirmReply = performSelfCheck(confirmReply);

        // Append title and source details to the caption
        cleanConfirmReply += `\n\nImage title: "${imgResult.title}"\nSource: ${imgResult.originUrl}`;

        // Send the image with the AI response as its caption!
        await wa.sendImage(chatJid, imgResult.filepath, cleanConfirmReply, { quoted: msg });

        // Save the actual reply with caption to short-term memory
        addShortTerm(chatJid, 'Eva', cleanConfirmReply);
        try { fs.unlinkSync(imgResult.filepath); } catch (_) { }

        diagnosticsState.lastResponseTime = Date.now() - startTime;
        log.queue('completed', chatJid, `Task finished in ${diagnosticsState.lastResponseTime}ms`);
        return `[SILENT]`;
      } catch (sendImgErr) {
        log.error(`Failed to send searched image: ${sendImgErr.message}`);
        return `[Eva-pre4]: I found an image for "${imageQuery}" but failed to send it. 🥺`;
      }
    } else {
      return `[Eva-pre4]: Sorry, I couldn't find any images of "${imageQuery}" on the web. 🥺`;
    }
  }

  // Route: CHECK_MEMORY
  if (intent.type === 'CHECK_MEMORY') {
    const shortTerm = getShortTerm(chatJid);
    const longTerm = loadLongTerm(chatJid);

    const shortTermStr = shortTerm.length === 0
      ? 'No recent conversation in buffer.'
      : shortTerm.map(m => `[${m.sender}]: ${m.content}`).join('\n');

    const longTermStr = longTerm.length === 0
      ? 'No long-term facts stored.'
      : longTerm.map((fact, index) => `${index + 1}. ${fact}`).join('\n');

    return `🧠 *[Eva-pre4] MEMORY DUMP* 🧠\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `*⏳ ROLLING CONVERSATION BUFFER*\n` +
      `_(Recent messages kept in memory)_\n` +
      `${shortTermStr}\n\n` +
      `*💾 LONG-TERM DATABASE*\n` +
      `_(Permanent facts I've remembered about you)_\n` +
      `${longTermStr}\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━`;
  }

  // Route 4: SAVE_MEMORY
  if (intent.type === 'SAVE_MEMORY') {
    let factToRemember = intent.payload;

    // Resolve pronouns so the bot knows who is who
    factToRemember = factToRemember.replace(/\b(you are|you're)\b/gi, 'Eva is');
    factToRemember = factToRemember.replace(/\b(your)\b/gi, "Eva's");
    factToRemember = factToRemember.replace(/\b(you)\b/gi, 'Eva');
    factToRemember = factToRemember.replace(/\b(i am|i'm)\b/gi, `${senderName} is`);
    factToRemember = factToRemember.replace(/\b(my)\b/gi, `${senderName}'s`);
    factToRemember = factToRemember.replace(/\b(me|i)\b/gi, `${senderName}`);

    // If there's an "is" or "=" separator, clean it up but keep the whole fact
    const separatorMatch = factToRemember.match(/^(.+?)\s+(?:is|stands for|=)\s+(.+)$/i);
    if (separatorMatch) {
      factToRemember = `${separatorMatch[1].trim()} is ${separatorMatch[2].trim()}`;
    }

    let data = loadLongTerm(chatJid);
    if (!Array.isArray(data)) data = Object.values(data);
    data.push(factToRemember);
    saveLongTerm(chatJid, data);

    return `[Eva-pre4]: 💾 *MEMORY SAVED!* Got it, I've locked that fact in my database! 🥰\nFact #${data.length}: \`${factToRemember}\``;
  }

  // Route 4.5: FORGET_MEMORY
  if (intent.type === 'FORGET_MEMORY') {
    let data = loadLongTerm(chatJid);
    if (!Array.isArray(data)) data = Object.values(data);
    const index = intent.index - 1; // Convert 1-based to 0-based

    if (index >= 0 && index < data.length) {
      const removed = data.splice(index, 1);
      saveLongTerm(chatJid, data);
      return `[Eva-pre4]: 🗑️ *MEMORY FORGOTTEN!* Removed Fact #${intent.index}: "${removed[0]}"! Slayy! 💅🏼`;
    } else {
      return `[Eva-pre4]: ⚠️ *MEMORY NOT FOUND!* Fact #${intent.index} doesn't exist, cutiee. Check /checkmem! 🥺`;
    }
  }

  // Route 5: SEARCH / CHAT
  // 1. Extract metadata and resolve names


  // Extract phone numbers and JIDs to query their profiles in real-time
  let phoneRegex;
  if (/username|profile|bio|status|who is|check|lookup/i.test(displayContent)) {
    // Eager matching: 9 to 15 digits, optionally separated by spaces/dashes
    phoneRegex = /\+?\b(?:\d[\s-]*){9,15}\b/g;
  } else {
    // Strict matching (requires + prefix)
    phoneRegex = /\+(?:\d[\s-]*){9,15}\b/g;
  }
  const jidRegex = /\b\d+@(?:s\.whatsapp\.net|g\.us|lid)\b/gi;
  const foundJids = new Set();

  if (mentionedJids) {
    mentionedJids.forEach(m => {
      const lower = m.toLowerCase();
      foundJids.add(lower);
      const resolved = resolveLidToJid(lower);
      if (resolved) foundJids.add(resolved.toLowerCase());
    });
  }

  const jidMatches = displayContent.match(jidRegex);
  if (jidMatches) {
    jidMatches.forEach(m => {
      const lower = m.toLowerCase();
      foundJids.add(lower);
      const resolved = resolveLidToJid(lower);
      if (resolved) foundJids.add(resolved.toLowerCase());
    });
  }

  const phoneMatches = displayContent.match(phoneRegex);
  if (phoneMatches) {
    phoneMatches.forEach(num => {
      const jid = wa.normalizeNumberToJid(num);
      if (jid) foundJids.add(jid);
    });
  }

  let realTimeProfileResults = '';
  if (foundJids.size > 0) {
    const list = Array.from(foundJids).slice(0, 3); // Max 3 queries to avoid rate-limiting or slowing down the pipeline
    realTimeProfileResults += `[REAL-TIME WHATSAPP PROFILE LOOKUP RESULTS]:\n`;
    realTimeProfileResults += `[CRITICAL INSTRUCTION: You MUST ONLY report names that are explicitly provided in the lookup results below. If a number/JID does not appear in this block OR has no "Contact/Username" line, you MUST say you could not find that person's username — do NOT guess, infer, or use the RESOLVED WHATSAPP NAMES cache to fill in gaps. The cache may have incorrect or outdated entries for different numbers that look similar.]\n`;
    for (const targetJid of list) {
      if (targetJid.endsWith('@g.us')) {
        try {
          const gName = await wa.getGroupName(targetJid);
          realTimeProfileResults += `- Group GID: ${targetJid}\n  Name/Subject: ${gName}\n`;
        } catch (e) {
          realTimeProfileResults += `- Group GID: ${targetJid}\n  Name/Subject: Unknown Group\n`;
        }
      } else {
        try {
          const profile = await wa.fetchWhatsAppProfile(targetJid);
          const cleanTarget = targetJid.split('@')[0];

          // Try to get the actual name from group metadata (live server query)
          let liveName = null;
          if (isGroup) {
            liveName = await wa.getGroupParticipantName(chatJid, targetJid);
            if (liveName) {
              // Update the cache with the fresh name from group metadata
              cacheJidName(targetJid, liveName);
            }
          }

          // Fall back to JID name cache ONLY if the cleaned JID is an exact match in cache
          const cachedName = resolveJidToName(targetJid);
          // Only use cached name if it's not just the raw number (i.e., a real name was stored)
          const displayName = liveName || (cachedName !== cleanTarget ? cachedName : null);

          realTimeProfileResults += `- Phone/JID: ${cleanTarget} (${targetJid})\n`;

          if (displayName) {
            realTimeProfileResults += `  Contact/Username: "${displayName}"\n`;
          } else {
            realTimeProfileResults += `  Contact/Username: NOT FOUND IN CACHE OR LIVE DATA\n`;
          }

          if (profile.exists) {
            realTimeProfileResults += `  Exists on WhatsApp: Yes\n`;
            if (profile.status) {
              realTimeProfileResults += `  Profile Status (About Bio): "${profile.status}"\n`;
            }
            if (profile.profilePictureUrl) {
              realTimeProfileResults += `  Profile Picture: "${profile.profilePictureUrl}"\n`;
            }
            if (profile.isBusiness && profile.businessDetails) {
              realTimeProfileResults += `  Is Business: Yes\n`;
              realTimeProfileResults += `  Business Description: "${profile.businessDetails.description}"\n`;
              realTimeProfileResults += `  Business Category: "${profile.businessDetails.category}"\n`;
            } else {
              realTimeProfileResults += `  Is Business: No\n`;
            }
          } else if (displayName) {
            realTimeProfileResults += `  Note: Real-time profile lookup could not fully verify this number, but the username "${displayName}" is known from group metadata or previous interactions.\n`;
          } else {
            realTimeProfileResults += `  Exists on WhatsApp: Could not verify (may have privacy restrictions or may not exist)\n`;
          }
        } catch (e) {
          log.error(`Orchestrator failed real-time lookup for JID ${targetJid}: ${e.message}`);
          const cleanTarget = targetJid.split('@')[0];
          realTimeProfileResults += `- Phone/JID: ${cleanTarget} (${targetJid})\n  Lookup Error: ${e.message}\n  Contact/Username: NOT FOUND\n`;
        }
      }
    }
    realTimeProfileResults += `\n`;
  }

  // Gather all memory contexts
  const shortTermList = getShortTerm(chatJid);
  let shortTermHistory = '';
  if (shortTermList.length > 0) {
    const historyItems = shortTermList.map(m => ({ ...m }));
    const lastItem = historyItems[historyItems.length - 1];
    if (lastItem.sender === senderName) {
      lastItem.content = displayContent; // Use raw displayContent (includes OCR and System notes)
    }
    shortTermHistory = historyItems.map(m => `${m.sender}: ${m.content}`).join('\n');
  } else {
    shortTermHistory = '';
  }

  const summaryObj = loadSummary(chatJid);
  const relevantLongTerm = retrieveLongTerm(chatJid, displayContent);

  // Construct context string to inject into LLM
  let memoryContext = '';
  if (summaryObj.summary) {
    memoryContext += `[SUMMARY OF OLDER CONVERSATIONS: ${summaryObj.summary}]\n\n`;
  }
  if (relevantLongTerm.length > 0) {
    memoryContext += `[RECALLED LONG-TERM MEMORY DETAILS:\n`;
    relevantLongTerm.forEach(mem => {
      memoryContext += `- ${mem}\n`;
    });
    memoryContext += `]\n\n`;
  }

  const enrichedHistory = `${memoryContext}${shortTermHistory}`;

  // 2. Generate initial response (or autonomous search request)
  let searchResults = null;
  const mediaType = wa.detectMediaType(msg);
  const isMediaMsg = Boolean(mediaType) || Boolean(base64Image);
  let rawReply = await generateReply(senderName, enrichedHistory, searchResults, displayContent, isMediaMsg, senderJid, chatJid, groupName, pushName, realTimeProfileResults, base64Image);

  // Strip SEARCH instructions if any remains
  if (rawReply.includes('[SEARCH:')) {
    const searchMatch = rawReply.match(/\[SEARCH:\s*(.+?)\]/i);
    if (searchMatch) {
      const subQuery = searchMatch[1].trim();
      log.info(`[Router] LLM requested sub-search during generation: ${subQuery}`);
      diagnosticsState.webSearchLogs.push(`${Date.now()}: Autonomous Search for "${subQuery}"`);

      // Notify chat of model-requested sub-search start
      try {
        await wa.sendMessage(chatJid, `🔎 *SEARCHING THE WEB!* I'm running an autonomous sub-search for "${subQuery}"... Hang tight! 😉`);
      } catch (e) {
        log.error(`Failed to send sub-search status update: ${e.message}`);
      }

      const subResults = await performWebSearch(subQuery, chatJid);

      // Dynamically crawl Google Images for a visual reference to send alongside text search results.
      let searchImageResult = null;
      try {
        searchImageResult = await performImageSearchAndDownload(subQuery);
      } catch (imgErr) {
        log.error(`Failed to fetch dynamic search image: ${imgErr.message}`);
      }

      rawReply = await generateReply(senderName, enrichedHistory, subResults, displayContent, isMediaMsg, senderJid, chatJid, groupName, pushName, realTimeProfileResults, base64Image);

      if (searchImageResult) {
        try {
          let cleanSearchReply = performSelfCheck(rawReply);
          cleanSearchReply += `\n\n📷 *Visual Reference for:* "${subQuery}"\nImage Source: ${searchImageResult.originUrl}`;

          await wa.sendImage(chatJid, searchImageResult.filepath, cleanSearchReply, { quoted: msg });
          try { fs.unlinkSync(searchImageResult.filepath); } catch (_) { }

          // Save to short term memory since we bypass the normal save at the bottom
          addShortTerm(chatJid, 'Eva', cleanSearchReply);

          diagnosticsState.lastResponseTime = Date.now() - startTime;
          log.queue('completed', chatJid, `Task finished in ${diagnosticsState.lastResponseTime}ms`);
          return `[SILENT]`;
        } catch (sendSearchImgErr) {
          log.error(`Failed to send search image reference: ${sendSearchImgErr.message}`);
        }
      }
    }
  }

  // Intercept IMAGE_SEARCH instructions if any
  if (rawReply.includes('[IMAGE_SEARCH:')) {
    const imageSearchMatch = rawReply.match(/\[IMAGE_SEARCH:\s*(.+?)\]/i);
    if (imageSearchMatch) {
      const imageQuery = imageSearchMatch[1].trim();
      log.info(`[Router] LLM requested image search during generation: ${imageQuery}`);

      try {
        await wa.sendMessage(chatJid, `🔎 *SEARCHING FOR IMAGE!* Finding a picture of "${imageQuery}"... Hang tight! 😉`);
      } catch (e) {
        log.error(`Failed to send image search status update: ${e.message}`);
      }

      const imgResult = await performImageSearchAndDownload(imageQuery);
      if (imgResult) {
        try {
          // Rewrite rawReply to not include the tag
          rawReply = rawReply.replace(/\[IMAGE_SEARCH:\s*(.+?)\]/gi, '').trim();
          if (!rawReply || rawReply === '[Eva-pre4]:') {
            rawReply = `[Eva-pre4]: I sent the image of *${imageQuery}* above! Slayy! 💅🏼✨`;
          }

          let cleanImageReply = performSelfCheck(rawReply);
          cleanImageReply += `\n\nImage title: "${imgResult.title}"\nSource: ${imgResult.originUrl}`;

          // Send the image with the LLM response as its caption!
          await wa.sendImage(chatJid, imgResult.filepath, cleanImageReply, { quoted: msg });
          try { fs.unlinkSync(imgResult.filepath); } catch (_) { }

          // Save to short term memory since we bypass the normal save at the bottom
          addShortTerm(chatJid, 'Eva', cleanImageReply);

          diagnosticsState.lastResponseTime = Date.now() - startTime;
          log.queue('completed', chatJid, `Task finished in ${diagnosticsState.lastResponseTime}ms`);
          return `[SILENT]`;
        } catch (sendImgErr) {
          log.error(`Failed to send searched image: ${sendImgErr.message}`);
          rawReply = `[Eva-pre4]: I found an image for "${imageQuery}" but failed to send it. 🥺`;
        }
      } else {
        rawReply = `[Eva-pre4]: Sorry, I couldn't find any images of "${imageQuery}" on the web. 🥺`;
      }
    }
  }


  // Parse AUTONOMOUS SAVE_MEMORY instructions
  const memorySaveMatches = [...rawReply.matchAll(/\[SAVE_MEMORY:\s*(.+?)\s*=\s*(.+?)\]/gi)];
  if (memorySaveMatches.length > 0) {
    let data = loadLongTerm(chatJid);
    // Normalize: long-term can be either array or object depending on write path
    if (!Array.isArray(data)) {
      // Convert object to array of "key: value" strings for consistency
      data = Object.entries(data).map(([k, v]) => `${k}: ${v}`);
    }
    for (const match of memorySaveMatches) {
      const key = match[1].trim();
      const val = match[2].trim();
      const factString = `${key}: ${val}`;
      // Avoid duplicates
      if (!data.some(f => f.toLowerCase().startsWith(key.toLowerCase() + ':'))) {
        data.push(factString);
      } else {
        // Update existing entry
        const idx = data.findIndex(f => f.toLowerCase().startsWith(key.toLowerCase() + ':'));
        if (idx !== -1) data[idx] = factString;
      }
      log.memory('save', chatJid, `Autonomous memory saved: ${key} = ${val}`);
    }
    saveLongTerm(chatJid, data);
    // Strip the tags from the final reply
    rawReply = rawReply.replace(/\[SAVE_MEMORY:\s*(.+?)\s*=\s*(.+?)\]/gi, '').trim();
  }

  // 4. Validate output
  const checkedReply = performSelfCheck(rawReply);

  // 5. Add short-term memory (AI reply only, user message is already added in main.js)
  addShortTerm(chatJid, 'Eva', checkedReply);

  // Summarization is removed to prevent GPU blocking. Simple sliding window handles the history.
  diagnosticsState.lastResponseTime = Date.now() - startTime;
  log.queue('completed', chatJid, `Task finished in ${diagnosticsState.lastResponseTime}ms`);
  return checkedReply;
}
