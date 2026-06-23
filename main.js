/**
 * Eva WhatsApp AI Assistant v1.0.0-pre3 — Main Entry Point
 * 
 * Event-driven architecture powered by:
 *   - Baileys (WhatsApp Web protocol)
 *   - LM Studio (OpenAI-compatible local LLM)
 *   - Dual-stage memory system (short-term roll, retrieved long-term)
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
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import pino from 'pino';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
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

/** Pause state for /pause command — per chat */
const pausedChats = new Map(); // chatJid -> timeout handle (or true)

/** Short-term memory toggle — per chat (default: enabled) */
const memDisabledChats = new Set();

/** Firewall Map: tracks pending LLM generations per chat to prevent Bad MAC errors */
const activeTriggers = new Map();
const firewallNotified = new Set();
const disabledVips = new Set(); // Stores JIDs of VIPs who temporarily disabled their VIP privileges

/** Processed incoming message IDs to prevent duplicate triggers (double responses) */
const processedMessageIds = new Set();

/** Tracks the last time the "busy/away" mention response was sent — per chat */
const lastBusyReplyTime = new Map();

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

async function extractVideoFrame(videoBuffer, msgId) {
    const tempVideoPath = path.resolve(`./downloads/temp_vid_${msgId}.mp4`);
    const tempFramePath = path.resolve(`./downloads/temp_frame_${msgId}.jpg`);
    
    // Ensure downloads dir exists
    fs.mkdirSync(path.resolve('./downloads'), { recursive: true });
    
    // Write buffer to temp file
    fs.writeFileSync(tempVideoPath, videoBuffer);
    
    try {
        const result = spawnSync(ffmpegPath, [
            '-y',
            '-i', tempVideoPath,
            '-ss', '00:00:00',
            '-vframes', '1',
            '-f', 'image2',
            tempFramePath
        ], { windowsHide: true });
        
        if (fs.existsSync(tempFramePath)) {
            const frameBuffer = fs.readFileSync(tempFramePath);
            return frameBuffer;
        } else {
            log.error(`FFmpeg failed to generate frame. Stderr: ${result.stderr?.toString()}`);
            return null;
        }
    } catch (e) {
        log.error(`FFmpeg execution crashed: ${e.message}`);
        return null;
    } finally {
        // Clean up temp files
        try { if (fs.existsSync(tempVideoPath)) fs.unlinkSync(tempVideoPath); } catch (_) {}
        try { if (fs.existsSync(tempFramePath)) fs.unlinkSync(tempFramePath); } catch (_) {}
    }
}

const MAPPINGS_FILE = path.resolve('./memory/alert_mappings.json');

function loadAlertMappings() {
    try {
        if (fs.existsSync(MAPPINGS_FILE)) {
            return JSON.parse(fs.readFileSync(MAPPINGS_FILE, 'utf-8'));
        }
    } catch (e) {
        log.error(`Failed to load alert mappings: ${e.message}`);
    }
    return {};
}

function saveAlertMappings(mappings) {
    try {
        const keys = Object.keys(mappings);
        if (keys.length > 200) {
            const sortedKeys = keys.sort((a, b) => mappings[a].timestamp - mappings[b].timestamp);
            for (let i = 0; i < 50; i++) {
                delete mappings[sortedKeys[i]];
            }
        }
        fs.mkdirSync(path.dirname(MAPPINGS_FILE), { recursive: true });
        fs.writeFileSync(MAPPINGS_FILE, JSON.stringify(mappings, null, 2), 'utf-8');
    } catch (e) {
        log.error(`Failed to save alert mappings: ${e.message}`);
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
    if (isFromMe && (text.includes('[DΞV7-') || text.includes('[Eva-'))) return;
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
        wa.syncGroupParticipants(chatJid).catch(() => {});
    }

    // Extract media and quoted text
    const mediaType = wa.detectMediaType(msg);
    const quotedText = wa.extractQuotedText(msg);
    const ctx = wa.getContextInfo(msg);

    // Reply-to-Alert interceptor: check if owner is replying to a direct contact alert
    if (isOwner && ctx?.stanzaId) {
        const mappings = loadAlertMappings();
        const alertInfo = mappings[ctx.stanzaId];
        if (alertInfo) {
            log.cmd(`Owner replying to contact alert ${ctx.stanzaId} from original chat ${alertInfo.chatJid}`);
            const ownerReplyText = text.trim();
            if (ownerReplyText) {
                const forwardText = `[Eva-pre3]: ✉️ *REPLY FROM MY CREATOR:* ${ownerReplyText}`;
                const quotePayload = {
                    key: {
                        remoteJid: alertInfo.chatJid,
                        id: alertInfo.msgId,
                        fromMe: alertInfo.senderJid === (wa.getBotJid() || settings.OWNER_JID)
                    },
                    message: {
                        conversation: ""
                    }
                };
                if (alertInfo.chatJid.endsWith('@g.us')) {
                    quotePayload.key.participant = alertInfo.senderJid;
                }
                await wa.sendMessage(alertInfo.chatJid, forwardText, { quoted: quotePayload });
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🚀 *REPLY SENT!* Forwarded your message back to that chat, Boss! Slayy! 💅🏼🖤`);
                return;
            }
        }
    }

    // Build the display content (media label + text)
    let displayContent = '';
    if (mediaType) {
        displayContent = text ? `${mediaType} ${text}` : mediaType;
    } else {
        displayContent = text;
    }

    if (!displayContent) return;

    // Resolve mentions
    const mentionedJids = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (mentionedJids.length > 0) {
        displayContent = resolveMentionsInText(displayContent, mentionedJids);
    }

    const messageToCheck = displayContent.toLowerCase();

    // Prepend Quoted Sender context
    if (quotedText) {
        const quotedName = wa.getQuotedDisplayName(msg) || 'Someone';
        displayContent = `[Replying to ${quotedName}: "${quotedText.trim().replace(/\n/g, ' ')}"]\n${displayContent}`;
    }

    // Log Incoming Message
    const chatLabel = isGroup ? `[GROUP: ${chatJid}]` : `[DM]`;
    const profileLabel = msg.pushName ? ` (profile: ${msg.pushName})` : '';
    log.chat(`${senderName}${profileLabel} (${senderJid}) ${chatLabel}`, displayContent);
    if (quotedText) {
        log.debug(`  ↳ Replying to: "${quotedText.slice(0, 80)}..."`);
    }

    // Persist to Chat Log
    appendChatLog(chatJid, senderName, displayContent);

    // ACL Check
    const allMonitored = [...settings.ALLOWED_CHATS, ...settings.GROUP_CHATS];
    const isAllowed = allMonitored.length === 0
        || allMonitored.includes(chatJid)
        || allMonitored.includes(senderJid)
        || isOwner;

    if (!isAllowed) {
        log.debug(`Skipped: ${senderName} (${chatJid}) not in allowed lists`);
        return;
    }

    // Add to rolling buffer
    addToBuffer(chatJid, senderName, displayContent);

    // ─── Command Processing ───────────────────────────────────────
    const trimmedText = text.trim().toLowerCase();

    // /help — Send help manual
    if (trimmedText === '/help') {
        log.cmd(`/help triggered by ${senderName}`);
        try {
            const helpPath = path.resolve('./prompts/help_guide.md');
            const helpNotes = fs.readFileSync(helpPath, 'utf-8');
            await wa.sendMessage(chatJid, helpNotes);
        } catch (e) {
            await wa.sendMessage(chatJid, '[Eva-pre3]: ⚠️ *SYSTEM ERROR!* Omgg, I couldn\'t load the help guide... D7 must have misplaced it 🥺👉🏼👈🏼');
        }
        return;
    }

    // /about — Send bot info
    if (trimmedText === '/about') {
        log.cmd(`/about triggered by ${senderName}`);
        try {
            const infoPath = path.resolve('./prompts/info.md');
            const infoText = fs.readFileSync(infoPath, 'utf-8');
            await wa.sendMessage(chatJid, infoText);
        } catch (e) {
            await wa.sendMessage(chatJid, '[Eva-pre3]: ⚠️ *SYSTEM ERROR!* Omgg, I couldn\'t load my info card... D7 must have misplaced it 🥺👉🏼👈🏼');
        }
        return;
    }

    // /mem on|off — Toggle rolling memory
    if (trimmedText.startsWith('/mem ')) {
        const mode = trimmedText.split(' ')[1];
        const canUse = isOwner || isMod;
        if (canUse) {
            if (mode === 'on') {
                memDisabledChats.delete(chatJid);
                log.cmd(`/mem on authorized for ${chatJid}`);
                await wa.sendMessage(chatJid, "[Eva-pre3]: 🧠 *SHORT-TERM MEMORY ONLINE!* I'll remember our chat now. Don't spam me though, slayy! 💅🏼✨");
            } else if (mode === 'off') {
                memDisabledChats.add(chatJid);
                clearShortTerm(chatJid);
                log.cmd(`/mem off authorized for ${chatJid}`);
                await wa.sendMessage(chatJid, "[Eva-pre3]: 🐟 *SHORT-TERM MEMORY WIPED!* Memory cleared! I have the memory of a goldfish now. What were we saying? 🥺");
            }
        } else {
            log.cmd(`/mem denied for ${senderName}`);
            if (isGroup && isMod) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🛡️ *COMMAND RESTRICTED!* Heyy, don't toggle my memory in group chats! Take it to our DMs, ${senderName}. 🤫🫶🏼`);
            } else {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Nice try, but you aren't on my VIP list. Go ask D7 if you want access! 😘💅🏼`);
            }
        }
        return;
    }

    // /pause <minutes> — Pause the bot in this chat
    if (trimmedText.startsWith('/pause')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            const parts = text.trim().split(/\s+/);
            if (parts.length === 2 && /^\d+$/.test(parts[1])) {
                const mins = parseInt(parts[1], 10);
                log.cmd(`/pause authorized for ${chatJid} — pausing for ${mins} minute(s)`);
                const existing = pausedChats.get(chatJid);
                if (existing) clearTimeout(existing);
                const timer = setTimeout(() => {
                    pausedChats.delete(chatJid);
                    log.system(`Pause complete for ${chatJid}. Resuming message handling.`);
                }, mins * 60 * 1000);
                pausedChats.set(chatJid, timer);

                const resumeTime = new Date(Date.now() + mins * 60 * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🤫 *HIBERNATION MODE ACTIVE!* I'm taking a nap for ${mins} minutes in here. I'll wake up at ${resumeTime}... don't miss me too much! 🫶🏼🥰`);
            } else {
                await wa.sendMessage(chatJid, '[Eva-pre3]: ⚠️ *FORMAT ERROR!* Tell me how many minutes to pause, cutiee: /pause <mins>. 👉🏼👈🏼');
            }
        } else {
            log.cmd(`/pause denied for ${senderName}`);
            if (isGroup && isMod) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🛡️ *COMMAND RESTRICTED!* Whoa, don't run pause commands in group chats! Take it to my DMs, ${senderName}. 🤫`);
            } else {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Nice try, but you aren't on my VIP list. Go ask D7 if you want access! 😘💅🏼`);
            }
        }
        return;
    }

    // /contact <message> — Alert Creator
    if (trimmedText.startsWith('/contact')) {
        const commandMatch = text.match(/^\/contact\s*([\s\S]*)$/i);
        const contactMsg = commandMatch ? commandMatch[1].trim() : '';

        if (!contactMsg) {
            await wa.sendMessage(chatJid, '[Eva-pre3]: ⚠️ *EMPTY ALERT!* I can\'t send a blank alert to D7, silly! Use: /contact <your message>. 🙄👉🏼👈🏼');
            return;
        }

        log.cmd(`/contact used by ${senderName} in ${chatJid}`);

        let chatContext = 'Direct Message';
        if (isGroup) {
            const groupName = await wa.getGroupName(chatJid);
            chatContext = `Group: ${groupName}`;
        }

        const ownerMessage = `🚨 *DIRECT CONTACT ALERT* 🚨\nFrom: ${senderName}\nChat: ${chatContext}\n\n*Message:*\n${contactMsg}`;
        const sentAlert = await wa.sendMessage(settings.OWNER_JID, ownerMessage);
        
        if (sentAlert && sentAlert.key && sentAlert.key.id) {
            const mappings = loadAlertMappings();
            mappings[sentAlert.key.id] = {
                chatJid: chatJid,
                msgId: msg.key.id,
                senderJid: senderJid,
                timestamp: Date.now()
            };
            saveAlertMappings(mappings);
        }

        await wa.sendMessage(chatJid, `[Eva-pre3]: 🚨 *ALERT DISPATCHED!* Sent directly to D7's device! Hope he isn't sleeping, omgg 🙈💖`);
        return;
    }

    // /logs [type|chats|chatId] — Extract logs (Owner Only)
    if (trimmedText.startsWith('/logs')) {
        if (!isOwner) {
            log.cmd(`/logs denied for unauthorized user: ${senderName}`);
            await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Nice try, but system logs are restricted to D7's eyes only! 🛡️💅🏼`);
            return;
        }

        const parts = text.trim().split(/\s+/);
        const subCmd = parts[1] ? parts[1].toLowerCase() : '';
        const systemLogTypes = ['activity', 'error', 'memory', 'lock'];

        if (!subCmd) {
            await wa.sendMessage(chatJid, `[Eva-pre3]: 📂 *LOG COMMANDS*\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n*System Logs:*\n• /logs [activity|error|memory|lock]\n\n*Chat Logs:*\n• /logs chats — List all saved chat IDs\n• /logs <chatId> — Retrieve full log for a chat`);
            return;
        }

        if (systemLogTypes.includes(subCmd)) {
            log.cmd(`/logs used by Owner for type: ${subCmd}`);
            const logFilePath = path.resolve(`./logs/${subCmd}.log`);

            if (!fs.existsSync(logFilePath)) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: ⚠️ *FILE NOT FOUND!* Log file \`${subCmd}.log\` is empty or doesn't exist yet.`);
                return;
            }

            try {
                const content = fs.readFileSync(logFilePath, 'utf-8');
                const lines = content.split('\n').filter(Boolean);
                const recentLines = lines.slice(-25).join('\n');
                const reply = `[Eva-pre3]: 📊 *LOGS RETRIEVED!* Recent lines from \`${subCmd}.log\`:\n\n\`\`\`\n${recentLines}\n\`\`\``;
                await wa.sendMessage(chatJid, reply);
            } catch (e) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: ⚠️ *READ ERROR!* Couldn't fetch logs: ${e.message}`);
            }
            return;
        }

        if (subCmd === 'chats') {
            log.cmd(`/logs chats used by Owner`);
            const logs = listChatLogs();
            if (logs.length === 0) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 📭 *NO CHAT LOGS FOUND!* No conversations have been saved yet.`);
                return;
            }
            const lines = logs.map((entry, i) => {
                const sizeKb = (entry.sizeBytes / 1024).toFixed(1);
                const lastMod = entry.lastModified.toLocaleString('en-GB', { timeZone: 'Asia/Colombo' });
                const displayName = resolveJidToName(entry.chatJid) || entry.chatJid;
                return `${i + 1}. \`${displayName}\`\n   ID: ${entry.chatJid}\n   📁 ${sizeKb} KB | 🕐 ${lastMod}`;
            }).join('\n\n');
            await wa.sendMessage(chatJid, `[Eva-pre3]: 📂 *SAVED CHAT LOGS* (${logs.length} chats)\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n${lines}\n\nUse \`/logs <chatId>\` or its number (e.g. \`/logs 1\`) to retrieve a full log.`);
            return;
        }

        const logs = listChatLogs();
        let match;
        const index = parseInt(subCmd, 10);
        if (/^\d+$/.test(subCmd) && index > 0 && index <= logs.length) {
            match = logs[index - 1];
        } else {
            match = logs.find(e =>
                e.chatJid === subCmd ||
                e.chatJid.startsWith(subCmd) ||
                e.filename.startsWith(subCmd)
            );
        }

        if (!match) {
            await wa.sendMessage(chatJid, `[Eva-pre3]: ⚠️ *NOT FOUND!* \`${subCmd}\` is neither a system log, a valid chat ID, nor a valid list number. Use \`/logs\` to see options.`);
            return;
        }

        log.cmd(`/logs ${match.chatJid} used by Owner`);
        const content = readChatLog(match.chatJid);

        if (!content) {
            await wa.sendMessage(chatJid, `[Eva-pre3]: 📭 *EMPTY LOG!* The log for \`${match.chatJid}\` exists but has no content yet.`);
            return;
        }

        try {
            const docBuffer = Buffer.from(content, 'utf8');
            const safeFilename = match.filename;
            await wa.sendDocument(chatJid, docBuffer, safeFilename, `📋 *Chat Log: ${match.chatJid}*\n${(content.split('\n').filter(Boolean).length)} messages | ${(match.sizeBytes / 1024).toFixed(1)} KB`);
        } catch (e) {
            log.error(`/logs document send failed: ${e.message} — falling back to text`);
            const lines = content.split('\n').filter(Boolean);
            const recent = lines.slice(-50).join('\n');
            await wa.sendMessage(chatJid, `[Eva-pre3]: 📋 *CHAT LOG (last 50 lines)*\n\`${match.chatJid}\`\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n${recent}`);
        }
        return;
    }

    // /emodebug [on|off] — Toggle Emote test modes (VIP Only)
    if (trimmedText.startsWith('/emodebug')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            const parts = trimmedText.split(/\s+/);
            if (parts.length === 2) {
                const arg = parts[1].toLowerCase();
                if (arg === 'on') {
                    emotions.setDebugBypass(chatJid, true);
                    log.cmd(`/emodebug enabled by ${senderName} in chat ${chatJid}`);
                    await wa.sendMessage(chatJid, '[Eva-pre3]: 🎭 *EMOTE DEBUG MODE ON!* Cooldowns disabled! Emotion media files are now 100% guaranteed to trigger in this chat! Slayy! 🔥🥰');
                } else if (arg === 'off') {
                    emotions.setDebugBypass(chatJid, false);
                    log.cmd(`/emodebug disabled by ${senderName} in chat ${chatJid}`);
                    await wa.sendMessage(chatJid, '[Eva-pre3]: 🎭 *EMOTE DEBUG MODE OFF!* Standard cooldowns and probability curves reactivated in this chat. 🛡️😊');
                } else {
                    await wa.sendMessage(chatJid, '[Eva-pre3]: ⚠️ *INVALID PARAMETER!* Use: /emodebug [on|off]');
                }
            } else {
                const isActive = emotions.getDebugBypass(chatJid);
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🎭 *EMOTE DEBUG MODE FOR THIS CHAT:* ${isActive ? '🟢 ON (No cooldowns, 100% chance)' : '🔴 OFF (Standard cooldowns)'}\n\nTo toggle: /emodebug [on|off] 💅🏼`);
            }
        } else {
            log.cmd(`/emodebug denied for ${senderName}`);
            await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Nice try, but emote debug is restricted to VIP Moderators. 😘`);
        }
        return;
    }

    // /checkmem — Check memory of the current chat
    if (trimmedText === '/checkmem') {
        log.cmd(`/checkmem used by ${senderName} in ${isGroup ? 'group' : 'DM'}`);
        const response = await routeMessage(msg, chatJid, senderName, text, isOwner, isMod, isGroup, mentionedJids);
        await wa.sendMessage(chatJid, response);
        return;
    }

    // /diag, /clear, /qa — Orchestrated Memory/Diagnostic Commands
    if (trimmedText === '/diag' || trimmedText === '/clear' || trimmedText.startsWith('/qa')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            log.cmd(`${trimmedText} used by ${senderName} in ${isGroup ? 'group' : 'DM'}`);
            const response = await routeMessage(msg, chatJid, senderName, text, isOwner, isMod, isGroup, mentionedJids);
            await wa.sendMessage(chatJid, response);
        } else {
            log.cmd(`${trimmedText} denied for ${senderName}`);
            await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Diagnostic logs and memory wipes are VIP-only, and you're not on the guest list. 😏`);
        }
        return;
    }

    // /rawsearch <query> — direct search test
    if (trimmedText.startsWith('/rawsearch')) {
        const canUse = isOwner || isMod;
        if (canUse) {
            const commandMatch = text.match(/^\/rawsearch\s*([\s\S]*)$/i);
            const query = commandMatch ? commandMatch[1].trim() : '';

            if (!query) {
                await wa.sendMessage(chatJid, '[Eva-pre3]: ⚠️ *QUERY REQUIRED!* Give me something to search for, cutiee! Use: /rawsearch <query> 🙄👉🏼👈🏼');
                return;
            }

            log.cmd(`/rawsearch used by ${senderName} for: ${query}`);
            await wa.sendMessage(chatJid, `[Eva-pre3]: 🔎 *WEB SCRAPING!* Bypassing my neural link... pulling raw search results for "${query}"... 🫶🏼`);

            try {
                const searchResults = await performWebSearch(query, chatJid);
                await wa.sendMessage(chatJid, searchResults);
            } catch (e) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: ⚠️ *SCRAPER CRASHED!* Scraper choked: ${e.message}. Tell D7 to look at my code! 🥺`);
            }
        } else {
            log.cmd(`/rawsearch denied for ${senderName}`);
            await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Nice try! Raw search tests are VIP-only. 😘💅🏼`);
        }
        return;
    }

    // /vip — VIP status check
    if (trimmedText.startsWith('/vip')) {
        const parts = trimmedText.split(/\s+/);

        if (parts.length === 2 && (parts[1] === 'on' || parts[1] === 'off')) {
            if (isOwner) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 👑 *ACTION INVALID!* Nice try, Boss! But you are literally my Creator. You can't toggle VIP mode on yourself, your administrative power is hardcoded into my central core. Slay, Boss! 👑`);
                return;
            }

            const canUse = isHostVip;
            if (canUse) {
                const mode = parts[1];
                if (mode === 'off') {
                    disabledVips.add(senderJid);
                    log.cmd(`/vip off used by ${senderName}. VIP status disabled.`);
                    await wa.sendMessage(chatJid, `[Eva-pre3]: 🎭 *POWER LIMITER ACTIVATED!* VIP status disabled. You are now acting as a normal user for QA testing. Enjoy the peasant life! 😉💅🏼`);
                } else if (mode === 'on') {
                    disabledVips.delete(senderJid);
                    log.cmd(`/vip on used by ${senderName}. VIP status enabled.`);
                    await wa.sendMessage(chatJid, `[Eva-pre3]: 👑 *POWER LIMITS REMOVED!* VIP status restored. Welcome back, Moderator! 🫶🏼`);
                }
            } else {
                log.cmd(`/vip toggle denied for ${senderName}`);
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🚫 *ACCESS DENIED!* Nice try! The VIP toggle command is restricted to VIP moderators. 😘`);
            }
        } else {
            log.cmd(`/vip status checked by ${senderName}`);
            if (isOwner) {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 👑 *ROLE:* \`CREATOR / OWNER\`\nYou have hardcoded master access to my core systems. Slay, Boss! 🪐👑`);
            } else if (isHostVip) {
                const isActive = !disabledVips.has(senderJid);
                await wa.sendMessage(chatJid, `[Eva-pre3]: 🛡️ *ROLE:* \`VIP MODERATOR\`\n*Privilege Status:* ${isActive ? '🟢 ACTIVE' : '🔴 DISABLED (peasant simulation)'}\n\n_(To toggle your VIP privileges, use /vip [on|off])_ 🫶🏼`);
            } else {
                await wa.sendMessage(chatJid, `[Eva-pre3]: 👤 *ROLE:* \`NORMAL USER\`\n*Privilege Status:* ⚪ NO VIP ACCESS\n\nYou do not have moderator permissions. Go ask D7 if you want access! 😊💅🏼`);
            }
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
    
    const isReplyingToBot = cleanQuotedJid && (
        cleanQuotedJid === cleanBotJid ||
        cleanQuotedJid === cleanJid(settings.OWNER_JID) ||
        (settings.OWNER_ALIASES && settings.OWNER_ALIASES.some(alias => cleanJid(alias) === cleanQuotedJid))
    ) && quotedText && quotedText.includes('[Eva-');
    
    const isReplyingToOwner = cleanQuotedJid && (
        cleanQuotedJid === cleanJid(settings.OWNER_JID) ||
        (settings.OWNER_ALIASES && settings.OWNER_ALIASES.some(alias => cleanJid(alias) === cleanQuotedJid))
    );

    const ownerNicknames = ['d7', 'desandu', 'dessa', 'desa', 'desabandu'];
    const botNames = ['eva', 'eva brown', 'evaa'];

    const isNicknameCalled = (text, nickname) => {
        const escapedNick = nickname.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(`(?:^|[^a-zA-Z0-9_\\/\\\\\\-\\.\\b])@?${escapedNick}(?:$|[^a-zA-Z0-9_\\/\\\\\\-\\.\\b])`, 'i');
        return regex.test(text);
    };

    const calledOwner = ownerNicknames.some(nick => isNicknameCalled(messageToCheck, nick));
    const calledBot = botNames.some(nick => isNicknameCalled(messageToCheck, nick));

    if (calledOwner && !calledBot && !isFromMe && !isReplyingToOwner) {
        const now = Date.now();
        const lastSent = lastBusyReplyTime.get(chatJid) || 0;
        const cooldownMs = (settings.OWNER_MENTION_COOLDOWN || 180) * 1000;
        
        if (now - lastSent < cooldownMs) {
            log.system(`Owner nickname mentioned by ${senderName} in chat ${chatJid}, but cooldown is active (${Math.ceil((cooldownMs - (now - lastSent)) / 1000)}s remaining). Skipping busy reply.`);
        } else {
            lastBusyReplyTime.set(chatJid, now);
            log.system(`Owner nickname mentioned by ${senderName}. Intercepting.`);
            await wa.simulateTyping(chatJid, 1500);

            const usedNick = ownerNicknames.find(nick => isNicknameCalled(messageToCheck, nick)) || ownerNicknames[0];
            const capitalizedNick = usedNick.charAt(0).toUpperCase() + usedNick.slice(1);

            const reply = `⚠️ *[Eva-pre3 ASSISTANT]*\n\n` +
                `Heyy! *${capitalizedNick}* is busy or away from his phone right now 🤫\n\n` +
                `But don't worry! I'm Eva, his AI assistant, and you can:\n\n` +
                `🤖 *Option 1: Chat with me!*\n` +
                `Just mention *'Eva'* or *'eva'* anywhere in your message, and I'll reply to you instantly! 🥰\n\n` +
                `🚨 *Option 2: Alert him directly!*\n` +
                `Type */contact <your message>* to ping an alert straight to his device! 🙈💖`;

            await wa.sendMessage(chatJid, reply);
            addToBuffer(chatJid, 'Eva', reply);
            return;
        }
    }

    // ─── Trigger Check & Intent Parsing ───────────────────────────
    log.debug(`[Trigger Check] cleanQuotedJid: ${cleanQuotedJid} | cleanBotJid: ${cleanBotJid} | quotedText: "${quotedText ? quotedText.slice(0, 30) : 'null'}" | isReplyingToBot: ${isReplyingToBot}`);

    // The bot triggers on direct bot mention keyword or bot quote reply
    const isMentioned = isReplyingToBot || settings.MENTION_TRIGGERS.some(trigger => isNicknameCalled(messageToCheck, trigger));

    if (!isMentioned) {
        log.debug(`No trigger in message from ${senderName}. Skipping.`);
        return;
    }

    // ─── AI Reply Pipeline ────────────────────────────────────────

    if (pausedChats.has(chatJid)) {
        log.debug(`Skipped AI generation: Chat ${chatJid} is paused`);
        return;
    }

    const pendingCount = activeTriggers.get(chatJid) || 0;
    if (pendingCount >= (settings.FIREWALL_LIMIT || 7)) {
        if (!firewallNotified.has(chatJid)) {
            log.system(`Firewall activated for ${chatJid}. Too many concurrent requests.`);
            await wa.sendMessage(chatJid, `[Eva-pre3]: ⚠️ *FIREWALL ACTIVATED!* Too many mentions at once! I'm processing earlier messages, wait your turn, cutiee! 🙄💅🏼`);
            firewallNotified.add(chatJid);
        }
        return;
    }

    activeTriggers.set(chatJid, pendingCount + 1);
    acquireLock(chatJid);

    messageQueue.push(async () => {
        try {
            log.system(`Trigger detected from ${senderName}. Generating reply... (${pendingCount + 1} active)`);

            const timeRegex = /\b(today|yesterday|tomorrow|recently|last year|this year|now|latest|current|news)\b/i;
            const searchRegex = /\b(search the web|search for|google|look up|find out|search internet|search)\b/i;
            let isSearch = timeRegex.test(messageToCheck) || searchRegex.test(messageToCheck);

            let thinkMsg = null;
            let showThinkingGif = false;

            if (isSearch) {
                thinkMsg = 'Digging through the web...';
                showThinkingGif = true;
            }

            if (showThinkingGif) {
                try {
                    const thinkingGifPath = emotions.getEmotionMedia('thinking');
                    if (thinkingGifPath) {
                        await wa.sendVideo(chatJid, thinkingGifPath, `_${thinkMsg}_`, { gifPlayback: true });
                    } else if (thinkMsg) {
                        await wa.sendMessage(chatJid, `_${thinkMsg}_`);
                    }
                } catch (thinkingGifErr) {
                    log.error(`Failed to send thinking GIF: ${thinkingGifErr.message}`);
                    try {
                        if (thinkMsg) await wa.sendMessage(chatJid, `_${thinkMsg}_`);
                    } catch (err) {
                        log.error(`Failed to send thinking text fallback: ${err.message}`);
                    }
                }
            }

            let augmentedContent = displayContent;
            let base64Image = null;
            
            const ctx = wa.getContextInfo(msg);
            const quotedMsg = ctx?.quotedMessage;
            
            const isMediaObject = (obj) => {
                if (!obj) return false;
                if (obj.imageMessage || obj.stickerMessage || obj.videoMessage) return true;
                if (obj.ephemeralMessage?.message) return isMediaObject(obj.ephemeralMessage.message);
                if (obj.viewOnceMessage?.message) return isMediaObject(obj.viewOnceMessage.message);
                if (obj.viewOnceMessageV2?.message) return isMediaObject(obj.viewOnceMessageV2.message);
                if (obj.documentWithCaptionMessage?.message) return isMediaObject(obj.documentWithCaptionMessage.message);
                return false;
            };

            const hasSticker = (obj) => {
                if (!obj) return false;
                if (obj.stickerMessage) return true;
                if (obj.ephemeralMessage?.message) return hasSticker(obj.ephemeralMessage.message);
                if (obj.viewOnceMessage?.message) return hasSticker(obj.viewOnceMessage.message);
                if (obj.viewOnceMessageV2?.message) return hasSticker(obj.viewOnceMessageV2.message);
                if (obj.documentWithCaptionMessage?.message) return hasSticker(obj.documentWithCaptionMessage.message);
                return false;
            };

            const hasVideo = (obj) => {
                if (!obj) return false;
                if (obj.videoMessage) return true;
                if (obj.ephemeralMessage?.message) return hasVideo(obj.ephemeralMessage.message);
                if (obj.viewOnceMessage?.message) return hasVideo(obj.viewOnceMessage.message);
                if (obj.viewOnceMessageV2?.message) return hasVideo(obj.viewOnceMessageV2.message);
                if (obj.documentWithCaptionMessage?.message) return hasVideo(obj.documentWithCaptionMessage.message);
                return false;
            };

            const isGif = (obj) => {
                if (!obj) return false;
                if (obj.videoMessage?.gifPlayback) return true;
                if (obj.ephemeralMessage?.message) return isGif(obj.ephemeralMessage.message);
                if (obj.viewOnceMessage?.message) return isGif(obj.viewOnceMessage.message);
                if (obj.viewOnceMessageV2?.message) return isGif(obj.viewOnceMessageV2.message);
                if (obj.documentWithCaptionMessage?.message) return isGif(obj.documentWithCaptionMessage.message);
                return false;
            };

            const extractEmbeddedThumbnail = (obj) => {
                if (!obj) return null;
                if (obj.videoMessage?.jpegThumbnail) return obj.videoMessage.jpegThumbnail;
                if (obj.imageMessage?.jpegThumbnail) return obj.imageMessage.jpegThumbnail;
                if (obj.ephemeralMessage?.message) return extractEmbeddedThumbnail(obj.ephemeralMessage.message);
                if (obj.viewOnceMessage?.message) return extractEmbeddedThumbnail(obj.viewOnceMessage.message);
                if (obj.viewOnceMessageV2?.message) return extractEmbeddedThumbnail(obj.viewOnceMessageV2.message);
                if (obj.documentWithCaptionMessage?.message) return extractEmbeddedThumbnail(obj.documentWithCaptionMessage.message);
                return null;
            };

            // Anti-Self-Scrape Protection: Check if quoted media was sent by the bot itself.
            // If the bot quotes its own image/GIF replies, prevent it from running media analysis on them.
            const isQuotedMedia = isMediaObject(quotedMsg) && (cleanQuotedJid !== cleanBotJid);
            
            if (mediaType === '[Photo]' || mediaType === '[Sticker]' || mediaType === '[Video]' || isQuotedMedia) {
                const quotedVideo = isQuotedMedia && hasVideo(quotedMsg);
                const quotedGif = isQuotedMedia && isGif(quotedMsg);
                const quotedSticker = isQuotedMedia && hasSticker(quotedMsg);
                
                const isVideo = mediaType === '[Video]' || quotedVideo;
                const isSticker = mediaType === '[Sticker]' || quotedSticker;
                const isActualGif = (mediaType === '[Video]' && (msg.message?.videoMessage?.gifPlayback || msg.message?.ephemeralMessage?.message?.videoMessage?.gifPlayback)) || quotedGif;
                
                let label = 'IMAGE';
                if (isSticker) label = 'STICKER';
                else if (isActualGif) label = 'GIF';
                else if (isVideo) label = 'VIDEO PREVIEW';
                
                await wa.sendMessage(chatJid, `[Eva-pre3]: 👁️ *ANALYZING ${label}...* Give me a second to look at this! 💅🏼`);
                
                try {
                    if (isVideo) {
                        const targetMsgObj = isQuotedMedia ? quotedMsg : msg.message;
                        const thumb = extractEmbeddedThumbnail(targetMsgObj);
                        if (thumb) {
                            const thumbBuffer = Buffer.isBuffer(thumb) ? thumb : Buffer.from(thumb);
                            base64Image = thumbBuffer.toString('base64');
                            log.system(`Successfully extracted and encoded ${label.toLowerCase()} thumbnail to base64. length: ${base64Image.length}`);
                        } else {
                            log.system(`No embedded thumbnail found for ${label.toLowerCase()}. Downloading file to extract first frame...`);
                            const mediaMsgToDownload = isQuotedMedia ? { message: quotedMsg } : msg;
                            const videoBuffer = await downloadMediaMessage(
                                mediaMsgToDownload,
                                'buffer',
                                {},
                                {
                                    logger: pino({ level: 'silent' }),
                                    reuploadRequest: sock.updateMediaMessage
                                }
                            );
                            if (videoBuffer) {
                                const frame = await extractVideoFrame(videoBuffer, msg.key.id || 'temp');
                                if (frame) {
                                    base64Image = frame.toString('base64');
                                    log.system(`Successfully extracted and encoded first frame of ${label.toLowerCase()} to base64. length: ${base64Image.length}`);
                                } else {
                                    log.error(`Failed to extract first frame from ${label.toLowerCase()} buffer`);
                                }
                            } else {
                                log.error(`Failed to download ${label.toLowerCase()} file for frame extraction`);
                            }
                        }
                    } else {
                        const mediaMsgToDownload = isQuotedMedia ? { message: quotedMsg } : msg;
                        const buffer = await downloadMediaMessage(
                            mediaMsgToDownload,
                            'buffer',
                            {},
                            {
                                logger: pino({ level: 'silent' }),
                                  reuploadRequest: sock.updateMediaMessage
                            }
                        );
                        if (buffer) {
                            base64Image = buffer.toString('base64');
                            log.system(`Successfully downloaded and encoded ${label.toLowerCase()} to base64. length: ${base64Image.length}`);
                        } else {
                            log.error(`Failed to download ${label.toLowerCase()} buffer`);
                        }
                    }
                } catch (mediaErr) {
                    log.error(`Failed to download media ${label.toLowerCase()}: ${mediaErr.message}`);
                }
            }

            if (thinkMsg && !showThinkingGif) {
                try {
                    await wa.sendMessage(chatJid, `_${thinkMsg}_`);
                } catch (err) {
                    log.error(`Failed to send think text: ${err.message}`);
                }
            }

            await wa.sendComposing(chatJid);

            const reply = await routeMessage(msg, chatJid, senderName, augmentedContent, isOwner, isMod, isGroup, mentionedJids, base64Image);

            // Auto-Emotion Suppression: If a web/search image is sent, the orchestrator appends
            // [NO_EMOTION] to the reply. We parse/strip it here to bypass the bot's own emotion GIF reactions.
            let cleanReply = reply;
            let sendEmotion = true;
            if (cleanReply.includes('[NO_EMOTION]')) {
                sendEmotion = false;
                cleanReply = cleanReply.replace('[NO_EMOTION]', '').trim();
            }

            if (cleanReply === '[SILENT]') {
                appendChatLog(chatJid, 'Eva', '[Sent image with caption to chat]');
                log.system(`Reply sent to ${senderName} (Silent Image Caption response)`);
                return;
            }

            try {
                const emotionMedia = sendEmotion ? emotions.evaluateMessage(messageToCheck, cleanReply, chatJid) : null;
                if (emotionMedia) {
                    const isVideo = /\.(mp4|gif)$/i.test(emotionMedia);
                    if (isVideo) {
                        await wa.sendVideo(chatJid, emotionMedia, cleanReply, { gifPlayback: true, quoted: msg });
                    } else {
                        await wa.sendImage(chatJid, emotionMedia, cleanReply, { quoted: msg });
                    }
                } else {
                    await wa.sendMessage(chatJid, cleanReply, { quoted: msg });
                }
            } catch (gifError) {
                log.error(`Emotion GIF evaluation/send failed, falling back to text: ${gifError.message}`);
                try {
                    await wa.sendMessage(chatJid, cleanReply, { quoted: msg });
                } catch (sendErr) {
                    log.error(`Text fallback also failed: ${sendErr.message}`);
                }
            }

            appendChatLog(chatJid, 'Eva', cleanReply);
            log.system(`Reply sent to ${senderName}`);


        } catch (e) {
            log.error(`Error in sequential message queue: ${e.message}`);
            try {
                await wa.sendMessage(chatJid, `[Eva-pre3]: ⚠️ *PIPELINE FAILURE!* Something went wrong in my neural link... D7 check my logs! 🥺`);
            } catch (sendErr) {
                log.error(`Failed to send error notification to chat: ${sendErr.message}`);
            }
        } finally {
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
    console.log('  ███████╗██╗   ██╗ █████╗ ');
    console.log('  ██╔════╝██║   ██║██╔══██╗');
    console.log('  █████╗  ██║   ██║███████║');
    console.log('  ██╔══╝  ╚██╗ ██╔╝██╔══██║');
    console.log('  ███████╗ ╚████╔╝ ██║  ██║');
    console.log('  ╚══════╝  ╚═══╝  ╚═╝  ╚═╝');
    console.log('  Eva Assistant v1.0.0-pre3');
    console.log('  Baileys + LM Studio Native Vision');
    console.log('');

    log.system('Starting Eva WhatsApp Assistant pre3...');
    log.system(`LM Studio endpoint: ${settings.LM_STUDIO_URL}`);
    log.system(`Monitored chats: ${settings.ALLOWED_CHATS.length} DMs, ${settings.GROUP_CHATS.length} groups`);
    log.system(`Triggers: ${settings.MENTION_TRIGGERS.join(', ')}`);

    try {
        await wa.connectWhatsApp(handleMessage);

        const shutdownHandler = async (signal) => {
            log.system(`Received ${signal}. Sending shutdown alert...`);
            try {
                await wa.sendMessage(settings.OWNER_JID, `[Eva-pre3]: 🛑 *SYSTEM OFFLINE!* I am shutting down or restarting... (Signal: ${signal}) 💤`);
            } catch (e) {
                log.error(`Failed to send shutdown alert: ${e.message}`);
            }
            setTimeout(() => {
                process.exit(0);
            }, 1500);
        };

        process.on('SIGINT', () => shutdownHandler('SIGINT'));
        process.on('SIGTERM', () => shutdownHandler('SIGTERM'));

    } catch (e) {
        log.error(`Fatal startup error: ${e.message}`);
        process.exit(1);
    }
}

main();
