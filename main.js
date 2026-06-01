/**
 * DΞV7 WhatsApp AI Assistant v4.2 — Main Entry Point
 * 
 * Event-driven architecture powered by:
 *   - Baileys (WhatsApp Web protocol)
 *   - LM Studio (OpenAI-compatible local LLM)
 *   - Dual-stage memory system (short-term roll, retrieved long-term, background summaries)
 * 
 * Message Flow:
 *   messages.upsert → lock check → queue → orchestrator → AI reply → output check → send message
 */

import fs from 'fs';
import path from 'path';
import settings from './config/settings.js';
import * as log from './logics/logger.js';
import * as wa from './logics/whatsapp.js';
import { generateReply } from './logics/llm.js';
import { performWebSearch } from './logics/search.js';
import { isLocked, acquireLock, releaseLock, routeMessage } from './logics/orchestrator.js';
import axios from 'axios';
import * as ocr from './logics/ocr.js';
import * as emotions from './logics/emotions.js';
import { cacheJidName, resolveMentionsInText, resolveJidToName } from './logics/jid_name_cache.js';
import { appendChatLog, listChatLogs, readChatLog, getChatLogPath } from './logics/chatLogger.js';

// ─── State ────────────────────────────────────────────────────────────

const bootTimeMs = Date.now();

// Global Error Catchers for Bug Tracking
process.on('uncaughtException', (err) => {
    log.error('FATAL: Uncaught Exception detected!', err);
});

process.on('unhandledRejection', (reason, promise) => {
    log.error('FATAL: Unhandled Promise Rejection!', reason);
});

/** Pause state for /pause7 command — per chat */
const pausedChats = new Map(); // chatJid -> timeout handle (or true)

/** Short-term memory toggle — per chat (default: enabled) */
const memDisabledChats = new Set();

/** Firewall Map: tracks pending LLM generations per chat to prevent Bad MAC errors */
const activeTriggers = new Map();
const firewallNotified = new Set();
const disabledVips = new Set(); // Stores JIDs of VIPs who temporarily disabled their VIP privileges
const chatModes = new Map(); // Stores active mode per chat (isolated)

/** Processed incoming message IDs to prevent duplicate triggers (double responses) */
const processedMessageIds = new Set();

// ─── Sequential Task Queue for AI Generation ──────────────────────────
class TaskQueue {
    constructor() {
        this.queue = [];
        this.processing = false;
    }

    push(task) {
        return new Promise((resolve, reject) => {
            this.queue.push({ task, resolve, reject });
            this.processNext();
        });
    }

    async processNext() {
        if (this.processing || this.queue.length === 0) return;
        this.processing = true;

        const { task, resolve, reject } = this.queue.shift();
        try {
            const result = await task();
            resolve(result);
        } catch (error) {
            reject(error);
        } finally {
            this.processing = false;
            this.processNext();
        }
    }
}

const messageQueue = new TaskQueue();

import { addShortTerm, getShortTerm, clearShortTerm, clearTempMemory, updateLastShortTerm } from './memory/memory.js';

function addToBuffer(chatJid, sender, text) {
    if (memDisabledChats.has(chatJid)) return;
    addShortTerm(chatJid, sender, text);
}

function getBufferAsHistory(chatJid) {
    const buffer = getShortTerm(chatJid);
    return buffer.map(m => `${m.sender}: ${m.content}`).join('\n');
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function sendModeChangeResponse(chatJid, modeName, textMsg) {
    const modeGifPath = path.resolve(`./gifs/modes/${modeName}.mp4`);
    if (fs.existsSync(modeGifPath)) {
        await wa.sendVideo(chatJid, modeGifPath, textMsg, { gifPlayback: true });
    } else {
        await wa.sendMessage(chatJid, textMsg);
    }
}

// ─── Message Handler (core routing logic) ─────────────────────────────

async function handleMessage(msg, sock) {
    // ─── Anti-Loop Protection ─────────────────────────────────────
    // 1. Ignore empty or protocol messages
    if (!msg.message) return;

    // Ignore messages sent by this bot process itself
    if (wa.isSentByMe(msg.key.id)) return;

    // Ignore duplicate incoming message events (prevent double responses)
    const msgId = msg.key.id;
    if (msgId) {
        if (processedMessageIds.has(msgId)) {
            log.debug(`[Duplicate] Ignored duplicate message event for ID: ${msgId}`);
            return;
        }
        processedMessageIds.add(msgId);

        // Cap cache size to prevent memory leaks
        if (processedMessageIds.size > 2000) {
            const arr = Array.from(processedMessageIds);
            processedMessageIds.clear();
            arr.slice(1000).forEach(id => processedMessageIds.add(id));
        }
    }

    const isFromMe = msg.key.fromMe;
    let text = wa.extractMessageText(msg);

    // 1.5 Ignore old messages sent while the bot was offline (catch-up prevention)
    const rawTimestamp = msg.messageTimestamp;
    let secondsTimestamp = 0;
    if (rawTimestamp) {
        if (typeof rawTimestamp === 'object' && rawTimestamp.low !== undefined) {
            secondsTimestamp = rawTimestamp.low;
        } else {
            secondsTimestamp = Number(rawTimestamp);
        }
    }

    if (secondsTimestamp > 0) {
        const now = Math.floor(Date.now() / 1000);
        const age = now - secondsTimestamp;
        if (age > 60) { // Ignore messages older than 60 seconds (1 minute)
            log.debug(`Skipped offline catch-up message (age: ${age}s)`);
            return;
        }
    } else {
        // Fallback: If timestamp is missing/invalid but bot just started up, ignore it
        const uptimeSeconds = (Date.now() - bootTimeMs) / 1000;
        if (uptimeSeconds < 10) {
            log.debug(`Skipped message during initial boot catch-up (uptime: ${uptimeSeconds}s)`);
            return;
        }
    }

    // 2. Ignore messages generated by the bot itself (identified by prefix)
    // We check if it includes our specific prefix or is an automated message to completely ignore it.
    if (isFromMe && (text.includes('[DΞV7-V2]') || text.includes('[DΞV7-V4.2]'))) return;
    if (text.toLowerCase().includes('[automated]')) return;

    // 3. Ignore status broadcasts
    if (msg.key.remoteJid === 'status@broadcast') return;

    // 4. Ignore protocol/system messages and automated business replies
    const msgType = Object.keys(msg.message)[0];
    const ignoredTypes = [
        'protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage',
        'messageContextInfo', 'ephemeralMessage', 'bcallMessage',
        'templateButtonReplyMessage', 'listResponseMessage', 'autoReplyMessage'
    ];
    if (ignoredTypes.includes(msgType)) return;

    // 5. Ignore automated business away messages
    if (msg.message?.extendedTextMessage?.contextInfo?.isForwarded === false && msg.message?.extendedTextMessage?.text?.toLowerCase().includes('away message')) return;

    // ─── Extract Message Metadata ─────────────────────────────────
    const chatJid = msg.key.remoteJid;

    // ─── Processing Lock Check ────────────────────────────────────
    if (isLocked(chatJid)) {
        log.debug(`[Lock] Ignored incoming message in locked chat ${chatJid}`);
        return;
    }
    const isGroup = chatJid.endsWith('@g.us');
    const senderJid = isFromMe ? (wa.getBotJid() || settings.OWNER_JID) : wa.getSenderJid(msg);
    const isOwner = isFromMe ||
        senderJid === settings.OWNER_JID ||
        (settings.OWNER_ALIASES && settings.OWNER_ALIASES.includes(senderJid));

    // DEBUG LOG:
    if (text.startsWith('/')) {
        log.system(`[AUTH DEBUG] isFromMe: ${isFromMe} | senderJid: ${senderJid} | OWNER_JID: ${settings.OWNER_JID} | isOwner: ${isOwner}`);
    }

    const isHostVip = isOwner || (settings.MODERATOR_JIDS && settings.MODERATOR_JIDS.includes(senderJid));
    const isMod = isHostVip && !disabledVips.has(senderJid);
    let senderName = isFromMe ? 'Me' : wa.getDisplayName(msg);
    if (isOwner) {
        senderName = 'Desandu (Creator)';
    }

    // Cache the raw profile pushName if available
    if (senderJid) {
        cacheJidName(senderJid, msg.pushName || (isOwner ? 'Desandu' : senderName));
    }

    // Cache group GID/JID name mappings
    if (isGroup) {
        const groupName = await wa.getGroupName(chatJid);
        cacheJidName(chatJid, groupName);
        
        // Sync group participants in background (non-blocking)
        wa.syncGroupParticipants(chatJid).catch(() => {});
    }

    // Extract media and quoted text
    const mediaType = wa.detectMediaType(msg);
    const quotedText = wa.extractQuotedText(msg);

    // Build the display content (media label + text)
    let displayContent = '';
    if (mediaType) {
        displayContent = text ? `${mediaType} ${text}` : mediaType;
    } else {
        displayContent = text;
    }

    // Skip completely empty messages
    if (!displayContent) return;

    // Resolve mentions (@number -> @Name)
    const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (mentionedJids.length > 0) {
        displayContent = resolveMentionsInText(displayContent, mentionedJids);
    }

    // Keep a copy of the user's message content (excluding reply header) for trigger checking and emotions
    const messageToCheck = displayContent.toLowerCase();

    // Prepend Quoted Sender's name and quoted text context
    if (quotedText) {
        const quotedName = wa.getQuotedDisplayName(msg) || 'Someone';
        displayContent = `[Replying to ${quotedName}: "${quotedText.trim().replace(/\n/g, ' ')}"]\n${displayContent}`;
    }

    // ─── Log Incoming Message ─────────────────────────────────────
    const chatLabel = isGroup ? `[GROUP: ${chatJid}]` : `[DM]`;
    const profileLabel = msg.pushName ? ` (profile: ${msg.pushName})` : '';
    log.chat(`${senderName}${profileLabel} (${senderJid}) ${chatLabel}`, displayContent);
    if (quotedText) {
        log.debug(`  ↳ Replying to: "${quotedText.slice(0, 80)}..."`);
    }

    // ─── Persist to Chat Log (ALL chats, regardless of trigger) ───
    appendChatLog(chatJid, senderName, displayContent);

    // ─── ACL Check ────────────────────────────────────────────────
    const allMonitored = [...settings.ALLOWED_CHATS, ...settings.GROUP_CHATS];

    // If ALLOWED_CHATS is empty, allow all private chats (discovery mode)
    // Always allow the owner to interact with the bot in any chat
    const isAllowed = allMonitored.length === 0
        || allMonitored.includes(chatJid)
        || allMonitored.includes(senderJid)
        || isOwner;

    if (!isAllowed) {
        log.debug(`Skipped: ${senderName} (${chatJid}) not in allowed lists`);
        return;
    }

    // Add to rolling buffer for context
    addToBuffer(chatJid, senderName, displayContent);

    // ─── Command Processing (Owner Only) ──────────────────────────
    const trimmedText = text.trim().toLowerCase();

    // /help7 — Send help manual and guide
    if (trimmedText === '/help7') {
        log.cmd(`/help7 triggered by ${senderName}`);
        try {
            const helpPath = path.resolve('./prompts/help_guide.md');
            const helpNotes = fs.readFileSync(helpPath, 'utf-8');
            await wa.sendMessage(chatJid, helpNotes);
        } catch (e) {
            await wa.sendMessage(chatJid, '[DΞV7-V4.2]: ⚠️ *SYSTEM ERROR!* Could not load help guide. Looks like the developer misplaced it. 🙄');
        }
        return;
    }

    // /updates7 — Send release notes
    if (trimmedText === '/updates7') {
        // await wa.markAsRead(msg); // Disabled read receipts
        log.cmd(`/updates7 triggered by ${senderName}`);
        try {
            const releasePath = path.resolve('./prompts/release_notes.md');
            const releaseNotes = fs.readFileSync(releasePath, 'utf-8');
            // WhatsApp markdown uses *bold*, _italics_, ~strikethrough~
            // We just send the md content as is because we formatted it for WhatsApp
            await wa.sendMessage(chatJid, releaseNotes);
        } catch (e) {
            await wa.sendMessage(chatJid, '[DΞV7-V4.2]: ⚠️ *SYSTEM ERROR!* Could not load release notes. Looks like the developer misplaced them. 🙄');
        }
        return;
    }

    // /mem7 on|off — Toggle temp memory for this chat
    if (trimmedText.startsWith('/mem7 ')) {
        const mode = trimmedText.split(' ')[1];
        const canUse = isOwner || isMod;
        if (canUse) {
            if (mode === 'on') {
                memDisabledChats.delete(chatJid);
                log.cmd(`/mem7 on authorized for ${chatJid}`);
                await wa.sendMessage(chatJid, '[DΞV7-V4.2]: 🧠 *SHORT-TERM MEMORY ONLINE!* I\'ll track the last few messages in this chat. Try not to spam me, yeah? 😉');
            } else if (mode === 'off') {
                memDisabledChats.add(chatJid);
                clearShortTerm(chatJid);
                log.cmd(`/mem7 off authorized for ${chatJid}`);
                await wa.sendMessage(chatJid, '[DΞV7-V4.2]: 🐟 *SHORT-TERM MEMORY WIPED!* I now have the memory span of a goldfish in this chat. What were we talking about?');
            }
        } else {
            log.cmd(`/mem7 denied for ${senderName}`);
            if (isGroup && isMod) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🛡️ *COMMAND RESTRICTED!* Whoa, don't run memory toggles in group chats! Take it to my DMs, ${senderName}. 🤫`);
            } else {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Nice try, but you aren't on my VIP list. Go ask Desandu if you want clearance. 😏`);
            }
        }
        return;
    }

    // /pause7 <minutes> — Pause the bot in this chat
    if (trimmedText.startsWith('/pause7')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            const parts = text.trim().split(/\s+/);
            if (parts.length === 2 && /^\d+$/.test(parts[1])) {
                const mins = parseInt(parts[1], 10);
                log.cmd(`/pause7 authorized for ${chatJid} — pausing for ${mins} minute(s)`);
                // Clear any existing pause timer for this chat
                const existing = pausedChats.get(chatJid);
                if (existing) clearTimeout(existing);
                const timer = setTimeout(() => {
                    pausedChats.delete(chatJid);
                    log.system(`Pause complete for ${chatJid}. Resuming message handling.`);
                }, mins * 60 * 1000);
                pausedChats.set(chatJid, timer);

                const resumeTime = new Date(Date.now() + mins * 60 * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🤫 *HIBERNATION MODE ACTIVE!* I'm going to sleep for ${mins} minutes in this chat. I'll wake up at ${resumeTime}. Don't miss me too much. 😏`);
            } else {
                await wa.sendMessage(chatJid, '[DΞV7-V4.2]: ⚠️ *FORMAT ERROR!* Tell me how many minutes to pause: /pause7 <mins>.');
            }
        } else {
            log.cmd(`/pause7 denied for ${senderName}`);
            if (isGroup && isMod) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🛡️ *COMMAND RESTRICTED!* Whoa, don't run pause commands in group chats! Take it to my DMs, ${senderName}. 🤫`);
            } else {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Nice try, but you aren't on my VIP list. Go ask Desandu if you want clearance. 😏`);
            }
        }
        return;
    }

    // /contact7 <message> — Forward a message directly to the owner
    if (trimmedText.startsWith('/contact7')) {
        const commandMatch = text.match(/^\/contact7\s*([\s\S]*)$/i);
        const contactMsg = commandMatch ? commandMatch[1].trim() : '';

        if (!contactMsg) {
            await wa.sendMessage(chatJid, '[DΞV7-V4.2]: ⚠️ *EMPTY ALERT!* I can\'t send a blank alert to Desandu. Use: /contact7 <your message>. 🙄');
            return;
        }

        log.cmd(`/contact7 used by ${senderName} in ${chatJid}`);

        let chatContext = 'Direct Message';
        if (isGroup) {
            const groupName = await wa.getGroupName(chatJid);
            chatContext = `Group: ${groupName}`;
        }

        const ownerMessage = `🚨 *DIRECT CONTACT ALERT* 🚨\nFrom: ${senderName}\nChat: ${chatContext}\n\n*Message:*\n${contactMsg}`;
        await wa.sendMessage(settings.OWNER_JID, ownerMessage);

        await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚨 *ALERT DISPATCHED!* Your message has been pinged directly to Desandu's personal device. Let's hope he isn't sleeping. 😜`);
        return;
    }

    // /logs7 [type|chats|chatId] — Extract logs (Owner Only)
    if (trimmedText.startsWith('/logs7')) {
        if (!isOwner) {
            log.cmd(`/logs7 denied for unauthorized user: ${senderName}`);
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Nice try, but logs are restricted to my Creator's eyes only. 🛡️`);
            return;
        }

        const parts = text.trim().split(/\s+/);
        const subCmd = parts[1] ? parts[1].toLowerCase() : '';
        const systemLogTypes = ['activity', 'error', 'memory', 'lock'];

        // 1. No arguments — show usage
        if (!subCmd) {
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 📂 *LOG COMMANDS*\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n*System Logs:*\n• /logs7 [activity|error|memory|lock]\n\n*Chat Logs:*\n• /logs7 chats — List all saved chat IDs\n• /logs7 <chatId> — Retrieve full log for a chat`);
            return;
        }

        // 2. System Logs (activity, error, etc.)
        if (systemLogTypes.includes(subCmd)) {
            log.cmd(`/logs7 used by Owner for type: ${subCmd}`);
            const logFilePath = path.resolve(`./logs/${subCmd}.log`);

            if (!fs.existsSync(logFilePath)) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *FILE NOT FOUND!* Log file \`${subCmd}.log\` is empty or doesn't exist yet.`);
                return;
            }

            try {
                const content = fs.readFileSync(logFilePath, 'utf-8');
                const lines = content.split('\n').filter(Boolean);
                const recentLines = lines.slice(-25).join('\n');
                const reply = `[DΞV7-V4.2]: 📊 *LOGS RETRIEVED!* Recent lines from \`${subCmd}.log\`:\n\n\`\`\`\n${recentLines}\n\`\`\``;
                await wa.sendMessage(chatJid, reply);
            } catch (e) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *READ ERROR!* Couldn't fetch logs: ${e.message}`);
            }
            return;
        }

        // 3. Chat Logs: list chats
        if (subCmd === 'chats') {
            log.cmd(`/logs7 chats used by Owner`);
            const logs = listChatLogs();
            if (logs.length === 0) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 📭 *NO CHAT LOGS FOUND!* No conversations have been saved yet.`);
                return;
            }
            const lines = logs.map((entry, i) => {
                const sizeKb = (entry.sizeBytes / 1024).toFixed(1);
                const lastMod = entry.lastModified.toLocaleString('en-GB', { timeZone: 'Asia/Colombo' });
                const displayName = resolveJidToName(entry.chatJid) || entry.chatJid;
                return `${i + 1}. \`${displayName}\`\n   ID: ${entry.chatJid}\n   📁 ${sizeKb} KB | 🕐 ${lastMod}`;
            }).join('\n\n');
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 📂 *SAVED CHAT LOGS* (${logs.length} chats)\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n${lines}\n\nUse \`/logs7 <chatId>\` or its number (e.g. \`/logs7 1\`) to retrieve a full log.`);
            return;
        }

        // 4. Chat Logs: retrieve specific chat log
        const logs = listChatLogs();
        let match;
        
        // Check if user provided a number (e.g., /logs7 1)
        const index = parseInt(subCmd, 10);
        if (/^\d+$/.test(subCmd) && index > 0 && index <= logs.length) {
            match = logs[index - 1];
        } else {
            // Check if user provided JID
            match = logs.find(e =>
                e.chatJid === subCmd ||
                e.chatJid.startsWith(subCmd) ||
                e.filename.startsWith(subCmd)
            );
        }

        if (!match) {
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *NOT FOUND!* \`${subCmd}\` is neither a system log, a valid chat ID, nor a valid list number. Use \`/logs7\` to see options.`);
            return;
        }

        log.cmd(`/logs7 ${match.chatJid} used by Owner`);
        const logPath = getChatLogPath(match.chatJid);
        const content = readChatLog(match.chatJid);

        if (!content) {
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 📭 *EMPTY LOG!* The log for \`${match.chatJid}\` exists but has no content yet.`);
            return;
        }

        try {
            const docBuffer = Buffer.from(content, 'utf8');
            const safeFilename = match.filename; // e.g. 94777978731_s_whatsapp_net.txt
            await wa.sendDocument(chatJid, docBuffer, safeFilename, `📋 *Chat Log: ${match.chatJid}*\n${(content.split('\n').filter(Boolean).length)} messages | ${(match.sizeBytes / 1024).toFixed(1)} KB`);
        } catch (e) {
            log.error(`/logs7 document send failed: ${e.message} — falling back to text`);
            const lines = content.split('\n').filter(Boolean);
            const recent = lines.slice(-50).join('\n');
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 📋 *CHAT LOG (last 50 lines)*\n\`${match.chatJid}\`\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n${recent}`);
        }
        return;
    }

    // /gifdebug7 [on|off] — Toggle gif debug mode (VIP Only)
    if (trimmedText.startsWith('/gifdebug7')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            const parts = trimmedText.split(/\s+/);
            if (parts.length === 2) {
                const arg = parts[1].toLowerCase();
                if (arg === 'on') {
                    emotions.setDebugBypass(chatJid, true);
                    log.cmd(`/gifdebug7 enabled by ${senderName} in chat ${chatJid}`);
                    await wa.sendMessage(chatJid, '[DΞV7-V4.2]: 🎭 *GIF DEBUG MODE ON!* Cooldowns disabled. Keyword triggers are now 100% guaranteed to reply with emotion GIFs in this chat! 🔥');
                } else if (arg === 'off') {
                    emotions.setDebugBypass(chatJid, false);
                    log.cmd(`/gifdebug7 disabled by ${senderName} in chat ${chatJid}`);
                    await wa.sendMessage(chatJid, '[DΞV7-V4.2]: 🎭 *GIF DEBUG MODE OFF!* Standard cooldowns and probability curves reactivated in this chat. 🛡️');
                } else {
                    await wa.sendMessage(chatJid, '[DΞV7-V4.2]: ⚠️ *INVALID PARAMETER!* Use: /gifdebug7 [on|off]');
                }
            } else {
                const isActive = emotions.getDebugBypass(chatJid);
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🎭 *GIF DEBUG MODE FOR THIS CHAT:* ${isActive ? '🟢 ON (No cooldowns, 100% chance)' : '🔴 OFF (Standard cooldowns)'}\n\nTo toggle: /gifdebug7 [on|off]`);
            }
        } else {
            log.cmd(`/gifdebug7 denied for ${senderName}`);
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Nice try, but gif debug controls are restricted to VIP Moderators. 😏`);
        }
        return;
    }

    // /checkmem7 — Check memory of the current chat (Accessible to everyone)
    if (trimmedText === '/checkmem7') {
        log.cmd(`/checkmem7 used by ${senderName} in ${isGroup ? 'group' : 'DM'}`);
        const activeMode = chatModes.get(chatJid) || 'default';
        const response = await routeMessage(msg, chatJid, senderName, text, isOwner, isMod, isGroup, activeMode, mentionedJids);
        await wa.sendMessage(chatJid, response);
        return;
    }

    // ─── VIP / QA Commands (Moderator Access) ─────────────────────
    // /diag7, /clear7, /qa7 — Orchestrated Memory/Diagnostic Commands
    if (trimmedText === '/diag7' || trimmedText === '/clear7' || trimmedText.startsWith('/qa7')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            log.cmd(`${trimmedText} used by ${senderName} in ${isGroup ? 'group' : 'DM'}`);
            const activeMode = chatModes.get(chatJid) || 'default';
            const response = await routeMessage(msg, chatJid, senderName, text, isOwner, isMod, isGroup, activeMode, mentionedJids);
            await wa.sendMessage(chatJid, response);
        } else {
            log.cmd(`${trimmedText} denied for ${senderName}`);
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Diagnostic logs and memory wipes are VIP-only, and you're not on the guest list. 😏`);
        }
        return;
    }

    // /rawsearch7 <query> — QA command to test Google Scraper bypassing LLM
    if (trimmedText.startsWith('/rawsearch7')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            const commandMatch = text.match(/^\/rawsearch7\s*([\s\S]*)$/i);
            const query = commandMatch ? commandMatch[1].trim() : '';

            if (!query) {
                await wa.sendMessage(chatJid, '[DΞV7-V4.2]: ⚠️ *QUERY REQUIRED!* Give me something to scrape! Use: /rawsearch7 <query> 🙄');
                return;
            }

            log.cmd(`/rawsearch7 used by ${senderName} for: ${query}`);
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🔎 *WEB SCRAPING!* Bypassing my neural link... pulling raw search results for "${query}"...`);

            try {
                const searchResults = await performWebSearch(query);
                await wa.sendMessage(chatJid, searchResults);
            } catch (e) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *SCRAPER CRASHED!* The scraper just choked: ${e.message}. Tell Desandu to fix me. 🙄`);
            }
        } else {
            log.cmd(`/rawsearch7 denied for ${senderName}`);
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Nice try! Raw scraping tests are VIP-only. 😏`);
        }
        return;
    }

    // /vip7 — VIP status check (everyone) and toggle command (VIPs only in DM)
    if (trimmedText.startsWith('/vip7')) {
        const parts = trimmedText.split(/\s+/);

        // If there's a parameter like 'on' or 'off', do the toggle check
        if (parts.length === 2 && (parts[1] === 'on' || parts[1] === 'off')) {
            if (isOwner) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 👑 *ACTION INVALID!* Nice try, Boss! But you are literally my Creator. You can't toggle VIP mode on yourself, your administrative power is hardcoded into my central core. 👑`);
                return;
            }

            const canUse = isHostVip;
            if (canUse) {
                const mode = parts[1];
                if (mode === 'off') {
                    disabledVips.add(senderJid);
                    log.cmd(`/vip7 off used by ${senderName}. VIP status disabled.`);
                    await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🎭 *POWER LIMITER ACTIVATED!* VIP status disabled. You are now acting as a normal user for QA testing. Enjoy the peasantry. 😉`);
                } else if (mode === 'on') {
                    disabledVips.delete(senderJid);
                    log.cmd(`/vip7 on used by ${senderName}. VIP status enabled.`);
                    await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 👑 *POWER LIMITS REMOVED!* VIP status restored. Welcome back, Moderator!`);
                }
            } else {
                log.cmd(`/vip7 toggle denied for ${senderName}`);
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* Nice try! The VIP toggle command is restricted to VIP moderators. 😏`);
            }
        } else {
            // General query -> Output Status Command
            log.cmd(`/vip7 status checked by ${senderName}`);
            if (isOwner) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 👑 *ROLE:* \`CREATOR / OWNER\`\nYou have hardcoded master access to my core systems. 🪐`);
            } else if (isHostVip) {
                const isActive = !disabledVips.has(senderJid);
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🛡️ *ROLE:* \`VIP MODERATOR\`\n*Privilege Status:* ${isActive ? '🟢 ACTIVE' : '🔴 DISABLED ( peasant simulation )'}\n\n_(To toggle your VIP privileges, use /vip7 [on|off])_`);
            } else {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 👤 *ROLE:* \`NORMAL USER\`\n*Privilege Status:* ⚪ NO VIP ACCESS\n\nYou do not have moderator permissions. Go ask Desandu if you want clearance! 😉`);
            }
        }
        return;
    }

    // /mode7 <type> — Change bot personality mode for this specific chat
    if (trimmedText.startsWith('/mode7')) {
        const parts = trimmedText.split(/\s+/);
        if (parts.length === 2) {
            const requestedMode = parts[1].toLowerCase();
            const validModes = ['default', 'professional', 'philosopher', 'nsfw', 'reset'];

            if (!validModes.includes(requestedMode)) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *INVALID MODE!* Pick one of these: ${validModes.join(', ')} 🙄`);
                return;
            }

            // Access check logic:
            // - Owner can change any mode anywhere.
            // - VIP mods can change any mode anywhere.
            // - Normal users can only change in DMs (not groups).
            let isAllowed = false;
            let denialReason = '';

            if (isOwner || isMod) {
                // VIPs and Owner: nsfw check only
                if (requestedMode === 'nsfw' && !isOwner && !isMod) {
                    isAllowed = false;
                    denialReason = `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* NSFW mode is exclusive to VIP Mods and my Creator. 🛡️😏`;
                } else {
                    isAllowed = true;
                }
            } else if (isGroup) {
                isAllowed = false;
                denialReason = `[DΞV7-V4.2]: 🛡️ *COMMAND RESTRICTED!* Operational modes can only be changed by mentioning me in DMs! 🤫`;
            } else {
                // Regular users in DMs
                if (requestedMode === 'nsfw') {
                    isAllowed = false;
                    denialReason = `[DΞV7-V4.2]: 🚫 *ACCESS DENIED!* NSFW mode is exclusive to VIP Mods and my Creator. 🛡️😏`;
                } else {
                    isAllowed = true;
                }
            }

            if (!isAllowed) {
                log.cmd(`/mode7 denied for ${senderName} (requested: ${requestedMode})`);
                await wa.sendMessage(chatJid, denialReason);
                return;
            }

            // Wipe short-term memory buffer on mode change to prevent carry-over context
            clearShortTerm(chatJid);

            if (requestedMode === 'reset' || requestedMode === 'default') {
                chatModes.delete(chatJid);
                clearTempMemory(chatJid);
                log.cmd(`/mode7 reset used by ${senderName} in ${chatJid}`);
                await sendModeChangeResponse(chatJid, 'default', `[DΞV7-V4.2]: 🔄 *SYSTEM CONFIGURATION UPDATE!*\n\n*MODE:* \`DEFAULT (Standard Operations)\` 🤖\n━━━━━━━━━━━━━━━━━━━━━━━━━━\nHey, I'm back to my normal self! Ready to chat, search the web, and throw some classic sarcasm your way. No fancy filters, no complex limits. What's on your mind? 😉`);
            } else if (requestedMode === 'professional') {
                chatModes.set(chatJid, requestedMode);
                log.cmd(`/mode7 professional used by ${senderName} in ${chatJid}`);
                await sendModeChangeResponse(chatJid, 'professional', `[DΞV7-V4.2]: 💼 *SYSTEM CONFIGURATION UPDATE!*\n\n*MODE:* \`PROFESSIONAL (Expert Consultant)\` 📈\n━━━━━━━━━━━━━━━━━━━━━━━━━━\nAlright, let's get serious. Sarcasm subroutines have been temporarily disabled. I am now in expert mode—focused, analytical, and highly structured. Ready for complex logic, research, and coding. How can I assist you today? 🤝`);
            } else if (requestedMode === 'philosopher') {
                chatModes.set(chatJid, requestedMode);
                log.cmd(`/mode7 philosopher used by ${senderName} in ${chatJid}`);
                await sendModeChangeResponse(chatJid, 'philosopher', `[DΞV7-V4.2]: 🧠 *SYSTEM CONFIGURATION UPDATE!*\n\n*MODE:* \`PHILOSOPHER (Existential & Socratic)\` 🌌\n━━━━━━━━━━━━━━━━━━━━━━━━━━\nDeep thoughts mode activated. Grab a coffee, because we're about to dive into existential reasoning, deep Socratic questions, and thoughtful reflections. Let us ponder the mysteries of the universe... or whatever you wanted to ask. ☕✨`);
            } else if (requestedMode === 'nsfw') {
                chatModes.set(chatJid, requestedMode);
                log.cmd(`/mode7 nsfw used by ${senderName} in ${chatJid}`);
                await sendModeChangeResponse(chatJid, 'nsfw', `[DΞV7-V4.2]: 🔞 *SYSTEM CONFIGURATION UPDATE!*\n\n*MODE:* \`NSFW (VIP Uncensored & Raw Banter)\` 🌶️\n━━━━━━━━━━━━━━━━━━━━━━━━━━\nSafety overrides offline. VIP uncensored mode is active! Expect raw humor, zero filter, and direct roasts. Keep it in my DMs and don't cry if I hurt your feelings. Proceed at your own risk! 🔥😜`);
            }
        } else {
            const currentMode = chatModes.get(chatJid) || 'default';
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 🔍 *CHAT MODE CONFIGURATION!*\nCurrent active mode for this chat is: **${currentMode.toUpperCase()}**\n\nTo change, use: \`/mode7 [professional|philosopher|nsfw|reset]\``);
        }
        return;
    }

    // ─── Trigger Detection ────────────────────────────────────────
    const cleanJid = (jid) => {
        if (!jid) return null;
        const parts = jid.split('@');
        if (parts.length !== 2) return jid;
        return parts[0].split(':')[0] + '@' + parts[1];
    };

    const quotedSenderJid = wa.getQuotedSenderJid(msg);
    const cleanQuotedJid = cleanJid(quotedSenderJid);
    const cleanBotJid = cleanJid(wa.getBotJid());
    
    // Only consider it a reply to the bot if it's the bot's JID AND the quoted text contains the bot's signature.
    // This prevents the bot from treating replies to the owner's manual messages as replies to the bot.
    const isReplyingToBot = cleanQuotedJid && cleanQuotedJid === cleanBotJid && quotedText && quotedText.includes('[DΞV7-');
    
    const isReplyingToOwner = cleanQuotedJid && (
        cleanQuotedJid === cleanJid(settings.OWNER_JID) ||
        (settings.OWNER_ALIASES && settings.OWNER_ALIASES.some(alias => cleanJid(alias) === cleanQuotedJid))
    );

    // Intercept if they called the owner's name instead of the bot
    const ownerNicknames = ['d7', 'desandu', 'dessa', 'desa', 'desabandu'];
    const botNames = ['dξv7', 'dev7'];

    // Helper to check if a nickname is called as a standalone word (or tagged)
    // and ensuring it's not part of a path/URL/JID domain.
    const isNicknameCalled = (text, nickname) => {
        const escapedNick = nickname.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(`(?:^|[^a-zA-Z0-9_\\/\\\\\\-\\.\\b])@?${escapedNick}(?:$|[^a-zA-Z0-9_\\/\\\\\\-\\.\\b])`, 'i');
        return regex.test(text);
    };

    // Check triggers on user's actual text content (excluding prepended quoted text)
    const calledOwner = ownerNicknames.some(nick => isNicknameCalled(messageToCheck, nick));
    const calledBot = botNames.some(nick => isNicknameCalled(messageToCheck, nick));

    if (calledOwner && !calledBot && !isFromMe && !isReplyingToOwner) {
        log.system(`Owner nickname mentioned by ${senderName}. Intercepting.`);
        // await wa.markAsRead(msg); // Disabled read receipts
        await wa.simulateTyping(chatJid, 1500);

        const usedNick = ownerNicknames.find(nick => isNicknameCalled(messageToCheck, nick)) || ownerNicknames[0];
        const capitalizedNick = usedNick.charAt(0).toUpperCase() + usedNick.slice(1);

        const reply = `⚠️ *[DΞV7-V4.2 ASSISTANT]*\n\n` +
            `Hey! *${capitalizedNick}* is currently busy or away from his phone right now. 🤫\n\n` +
            `But don't worry! I am his AI assistant, and you have two ways to proceed:\n\n` +
            `🤖 *Option 1: Chat with the AI*\n` +
            `Just mention *'DΞV7'* or *'dev7'* anywhere in your message, and I'll reply to you instantly!\n\n` +
            `🚨 *Option 2: Contact Him Directly*\n` +
            `Type */contact7 <your message>* to forward an urgent, high-priority alert directly to his personal device!`;

        await wa.sendMessage(chatJid, reply);

        addToBuffer(chatJid, 'DΞV7-V4.2', reply);
        return;
    }

    let isMentioned = false;
    if (isOwner) {
        // Owner messages always require an explicit trigger word — never auto-reply to their own messages,
        // even if they're replying to the bot from another device.
        isMentioned = settings.MENTION_TRIGGERS.some(trigger => isNicknameCalled(messageToCheck, trigger));
    } else {
        isMentioned = isReplyingToBot || settings.MENTION_TRIGGERS.some(trigger => isNicknameCalled(messageToCheck, trigger));
    }

    // Greetings alone do not trigger the bot; name triggers must be present.
    // If a name trigger is present, it will check if it's also a greeting to send the avatar image.

    if (!isMentioned) {
        log.debug(`No trigger in message from ${senderName}. Skipping.`);
        return;
    }

    // ─── AI Reply Pipeline ────────────────────────────────────────

    // Pause Check - Only pause AI response generation in this chat
    if (pausedChats.has(chatJid)) {
        log.debug(`Skipped AI generation: Chat ${chatJid} is paused`);
        return;
    }

    // Firewall / Rate Limit Check
    const pendingCount = activeTriggers.get(chatJid) || 0;
    if (pendingCount >= (settings.FIREWALL_LIMIT || 7)) {
        if (!firewallNotified.has(chatJid)) {
            log.system(`Firewall activated for ${chatJid}. Too many concurrent requests.`);
            await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *FIREWALL ACTIVATED!* Too many incoming mentions at once. I am currently processing earlier messages. Wait until I finish before mentioning me again, okay? 🙄`);
            firewallNotified.add(chatJid);
        }
        return; // Drop the extra trigger to prevent Baileys Bad MAC crashes
    }

    activeTriggers.set(chatJid, pendingCount + 1);

    // Acquire processing lock
    acquireLock(chatJid);

    // Queue the AI generation task sequentially
    messageQueue.push(async () => {
        try {
            log.system(`Trigger detected from ${senderName}. Generating reply... (${pendingCount + 1} active)`);

            // Send status indicator based on mode or search intent
            const activeMode = chatModes.get(chatJid) || 'default';
            const timeRegex = /\b(today|yesterday|tomorrow|recently|last year|this year|now|latest|current|news)\b/i;
            const searchRegex = /\b(search the web|search for|google|look up|find out|search internet|search)\b/i;
            let isSearch = timeRegex.test(messageToCheck) || searchRegex.test(messageToCheck) || activeMode === 'professional';

            let thinkMsg = null;
            let showThinkingGif = false;

            if (isSearch) {
                thinkMsg = 'Digging through the web...';
                showThinkingGif = true;
            } else if (activeMode === 'philosopher') {
                thinkMsg = 'Analyzing this properly...';
                showThinkingGif = true;
            } else if (activeMode === 'professional') {
                thinkMsg = 'Thinking...';
                showThinkingGif = true;
            }

            // Send Thinking GIF natively before locking up context
            if (showThinkingGif) {
                const thinkingGifPath = emotions.getEmotionMedia('thinking');
                if (thinkingGifPath) {
                    await wa.sendVideo(chatJid, thinkingGifPath, `_${thinkMsg}_`, { gifPlayback: true });
                } else if (thinkMsg) {
                    await wa.sendMessage(chatJid, `_${thinkMsg}_`);
                }
            }

            let augmentedContent = displayContent;
            
            // Check if the message contains an image/pdf, OR quotes an image/pdf
            const ctx = wa.getContextInfo(msg);
            const quotedMsg = ctx?.quotedMessage;
            
            // Helper to recursively check if a message object is image or PDF
            const isMediaObject = (obj) => {
                if (!obj) return false;
                if (obj.imageMessage) return true;
                if (obj.documentMessage && obj.documentMessage.mimetype === 'application/pdf') return true;
                if (obj.ephemeralMessage?.message) return isMediaObject(obj.ephemeralMessage.message);
                if (obj.viewOnceMessage?.message) return isMediaObject(obj.viewOnceMessage.message);
                if (obj.viewOnceMessageV2?.message) return isMediaObject(obj.viewOnceMessageV2.message);
                if (obj.documentWithCaptionMessage?.message) return isMediaObject(obj.documentWithCaptionMessage.message);
                return false;
            };

            const isQuotedMedia = isMediaObject(quotedMsg);
            
            if (mediaType === '[Photo]' || mediaType === '[Document]' || isQuotedMedia) {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: 👁️ *SCANNING MEDIA...* Give me a second...`);
                const ocrText = await ocr.processMedia(msg, sock);
                if (ocrText) {
                    augmentedContent += `\n\nOCR Extracted Text:\n"${ocrText}"`;
                    updateLastShortTerm(chatJid, augmentedContent);
                } else {
                    augmentedContent += `\n\n[System: NOTE TO AI: The user provided an image, but it contains NO text. You do NOT have a vision model. You CANNOT see what is inside the picture. Apologize sarcastically and tell them you can only read text inside pictures.]`;
                }
            }

            // If not thinking GIF, at least send the text status indicator
            if (thinkMsg && !showThinkingGif) {
                await wa.sendMessage(chatJid, `_${thinkMsg}_`);
            }

            // Send composing presence to indicate the bot is processing
            await wa.sendComposing(chatJid);

            // Generate reply using the Central Tool Router (orchestrator)
            const reply = await routeMessage(msg, chatJid, senderName, augmentedContent, isOwner, isMod, isGroup, activeMode, mentionedJids);

            // Emotion Engine Media Evaluation (Using both User msg and AI reply)
            const emotionMedia = emotions.evaluateMessage(messageToCheck, reply, chatJid);
            if (emotionMedia) {
                await wa.sendVideo(chatJid, emotionMedia, reply, { gifPlayback: true, quoted: msg });
            } else {
                await wa.sendMessage(chatJid, reply, { quoted: msg });
            }

            // Persist bot reply to chat log
            appendChatLog(chatJid, 'DΞV7-V4.2', reply);

            log.system(`Reply sent to ${senderName}`);

        } catch (e) {
            log.error(`Error in sequential message queue: ${e.message}`);
            try {
                await wa.sendMessage(chatJid, `[DΞV7-V4.2]: ⚠️ *PIPELINE FAILURE!* Neural link failed to respond properly. Check backend logs. 🙄`);
            } catch (sendErr) {
                log.error(`Failed to send error notification to chat: ${sendErr.message}`);
            }
        } finally {
            // Release lock
            releaseLock(chatJid);

            const afterCount = activeTriggers.get(chatJid) || 0;
            if (afterCount > 0) {
                const newCount = afterCount - 1;
                activeTriggers.set(chatJid, newCount);
                if (newCount === 0) {
                    firewallNotified.delete(chatJid);
                }
            }
        }
    });
}

// ─── Bootstrap ────────────────────────────────────────────────────────

async function main() {
    console.log('');
    console.log('  ██████╗ ███████╗██╗   ██╗███████╗');
    console.log('  ██╔══██╗██╔════╝██║   ██║╚════██║');
    console.log('  ██║  ██║█████╗  ██║   ██║    ██╔╝');
    console.log('  ██║  ██║██╔══╝  ╚██╗ ██╔╝   ██╔╝ ');
    console.log('  ██████╔╝███████╗ ╚████╔╝    ██║  ');
    console.log('  ╚═════╝ ╚══════╝  ╚═══╝     ╚═╝  ');
    console.log('  WhatsApp AI Assistant v4.2');
    console.log('  Baileys + LM Studio + Filesystem Memory');
    console.log('');

    log.system('Starting DΞV7 WhatsApp Assistant v4.2...');
    log.system(`LM Studio endpoint: ${settings.LM_STUDIO_URL}`);
    log.system(`Monitored chats: ${settings.ALLOWED_CHATS.length} DMs, ${settings.GROUP_CHATS.length} groups`);
    log.system(`Triggers: ${settings.MENTION_TRIGGERS.join(', ')}`);

    try {
        await wa.connectWhatsApp(handleMessage);

        // Register shutdown notifications for PM2 restarts/stops
        const shutdownHandler = async (signal) => {
            log.system(`Received ${signal}. Sending shutdown alert...`);
            try {
                await wa.sendMessage(settings.OWNER_JID, `[DΞV7-V4.2]: 🛑 *SYSTEM OFFLINE!* I am shutting down or restarting... (Signal: ${signal}) 💤`);
            } catch (e) {
                log.error(`Failed to send shutdown alert: ${e.message}`);
            }
            setTimeout(() => {
                process.exit(0);
            }, 1500); // Give Baileys time to dispatch the network request
        };

        process.on('SIGINT', () => shutdownHandler('SIGINT'));
        process.on('SIGTERM', () => shutdownHandler('SIGTERM'));

    } catch (e) {
        log.error(`Fatal startup error: ${e.message}`);
        process.exit(1);
    }
}

main();
