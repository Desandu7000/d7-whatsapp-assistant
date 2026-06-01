/**
 * WhatsApp connection module using Baileys (WhatsApp Web Socket protocol).
 * 
 * Replaces the old Playwright-based browser automation entirely.
 * No DOM scraping, no unread badge scanning, no chat opening/closing.
 * 
 * Architecture:
 *   - Uses @whiskeysockets/baileys for direct WA Web protocol
 *   - Multi-file auth state persisted in sessions/auth/
 *   - QR code displayed in terminal on first run
 *   - Auto-reconnects on disconnect (unless logged out)
 */

import makeWASocket, {
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import fs from 'fs';
import settings from '../config/settings.js';
import * as log from './logger.js';
import qrcode from 'qrcode-terminal';
import { cacheJidName, resolveJidToName, cacheLidToJid, resolveLidToJid } from './jid_name_cache.js';

// Suppress verbose Baileys internal logs
const baileysLogger = pino({ level: 'silent' });

/** @type {import('@whiskeysockets/baileys').WASocket | null} */
let sock = null;

/** Stores the bot's own JID once connected */
let botJid = null;

// Keep track of message IDs sent by the bot to prevent self-looping
const sentMessageIds = new Set();

let hasSentStartupNotification = false;

/**
 * Initializes the Baileys WhatsApp connection.
 * 
 * @param {Function} onMessage - Callback invoked on each new incoming message
 *   Signature: onMessage(msg, sock) where msg is the raw Baileys message object
 * @returns {Promise<import('@whiskeysockets/baileys').WASocket>}
 */
export async function connectWhatsApp(onMessage) {
    // Ensure auth directory exists
    fs.mkdirSync(settings.SESSIONS_DIR, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(settings.SESSIONS_DIR);
    const { version } = await fetchLatestBaileysVersion();

    log.system(`Baileys version: ${version.join('.')}`);
    log.system('Connecting to WhatsApp...');

    sock = makeWASocket({
        version,
        auth: state,
        logger: baileysLogger,
        browser: ['DΞV7 Assistant', 'Chrome', '120.0.0'],
        generateHighQualityLinkPreview: false,
        syncFullHistory: false,
    });

    // ─── Connection State Handler ─────────────────────────────────
    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            log.system('QR code displayed in terminal. Scan with WhatsApp to authenticate.');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'open') {
            botJid = sock.user?.id || null;
            log.system(`Connected as: ${botJid}`);
            log.system('Listening for messages...');

            // Notify owner of startup
            try {
                if (!hasSentStartupNotification) {
                    await sendMessage(settings.OWNER_JID, '[DΞV7-V4.2]: 🚀 *I\'M AWAKE!* Neural link online, system booted up, and running under PM2. Try not to break me again!! 😏');
                    hasSentStartupNotification = true;
                }
            } catch (e) {
                log.error(`Failed to send system startup notification: ${e.message}`);
            }
        }

        if (connection === 'close') {
            const statusCode = (lastDisconnect?.error instanceof Boom)
                ? lastDisconnect.error.output?.statusCode
                : null;

            if (statusCode === DisconnectReason.loggedOut) {
                log.error('Logged out from WhatsApp. Delete sessions/auth/ and re-scan QR.');
            } else {
                log.warn(`Connection closed (code: ${statusCode}). Reconnecting in 5s...`);
                setTimeout(() => connectWhatsApp(onMessage), 5000);
            }
        }
    });

    // ─── Credential Persistence ───────────────────────────────────
    sock.ev.on('creds.update', saveCreds);

    // ─── Contact Synchronization Event Handlers ──────────────────
    // Cache s.whatsapp.net, g.us, and lid JIDs.
    const isValidJid = (jid) => jid && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@g.us') || jid.endsWith('@lid'));

    sock.ev.on('contacts.upsert', (contacts) => {
        for (const contact of contacts) {
            const jid = contact.id;
            const name = contact.verifiedName || contact.name || contact.notify;
            if (isValidJid(jid) && name) {
                cacheJidName(jid, name);
            }
            // Only cache LID→JID if the target is a real phone JID, not another LID
            if (contact.lid && contact.id && !contact.id.endsWith('@lid')) {
                cacheLidToJid(contact.lid, contact.id);
                if (name) cacheJidName(contact.lid, name);
            }
        }
    });

    sock.ev.on('contacts.update', (updates) => {
        for (const update of updates) {
            const jid = update.id;
            const name = update.verifiedName || update.name || update.notify;
            if (isValidJid(jid) && name) {
                cacheJidName(jid, name);
            }
            // Only cache LID→JID if the target is a real phone JID, not another LID
            if (update.lid && update.id && !update.id.endsWith('@lid')) {
                cacheLidToJid(update.lid, update.id);
                if (name) cacheJidName(update.lid, name);
            }
        }
    });

    sock.ev.on('messaging-history.set', ({ contacts }) => {
        if (contacts) {
            for (const contact of contacts) {
                const jid = contact.id;
                const name = contact.verifiedName || contact.name || contact.notify;
                if (isValidJid(jid) && name) {
                    cacheJidName(jid, name);
                }
                // Only cache LID→JID if the target is a real phone JID, not another LID
                if (contact.lid && contact.id && !contact.id.endsWith('@lid')) {
                    cacheLidToJid(contact.lid, contact.id);
                    if (name) cacheJidName(contact.lid, name);
                }
            }
        }
    });

    // ─── Message Event Handler ────────────────────────────────────
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        log.system(`[UPSERT DEBUG] Received ${messages.length} messages, type: ${type}`);
        for (const msg of messages) {
            log.system(`  -> ID: ${msg.key.id} | JID: ${msg.key.remoteJid} | fromMe: ${msg.key.fromMe}`);
        }

        // Process both real-time notifications and self-sent/synced message appends
        if (type !== 'notify' && type !== 'append') return;

        for (const msg of messages) {
            try {
                await onMessage(msg, sock);
            } catch (e) {
                log.error(`Message handler error: ${e.message}`);
            }
        }
    });

    return sock;
}

/**
 * Recursively extracts text from any Baileys message object structure.
 */
export function getMessageText(m) {
    if (!m) return '';
    if (typeof m === 'string') return m;
    
    // Unwrap container messages
    if (m.ephemeralMessage?.message) return getMessageText(m.ephemeralMessage.message);
    if (m.viewOnceMessage?.message) return getMessageText(m.viewOnceMessage.message);
    if (m.viewOnceMessageV2?.message) return getMessageText(m.viewOnceMessageV2.message);
    if (m.documentWithCaptionMessage?.message) return getMessageText(m.documentWithCaptionMessage.message);
    
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        m.templateButtonReplyMessage?.selectedDisplayText ||
        m.buttonsResponseMessage?.selectedDisplayText ||
        m.listResponseMessage?.title ||
        ''
    );
}

/**
 * Extracts the text content from any Baileys message type.
 * Returns empty string for unsupported/media-only messages.
 */
export function extractMessageText(msg) {
    return getMessageText(msg.message);
}

/**
 * Extracts contextInfo containing quoted messages or mentions from any message type,
 * unwrapping ephemeral or view-once containers if present.
 */
export function getContextInfo(msg) {
    const m = msg.message;
    if (!m) return null;

    const checkContext = (messageContent) => {
        if (!messageContent) return null;
        if (messageContent.ephemeralMessage?.message) return checkContext(messageContent.ephemeralMessage.message);
        if (messageContent.viewOnceMessage?.message) return checkContext(messageContent.viewOnceMessage.message);
        if (messageContent.viewOnceMessageV2?.message) return checkContext(messageContent.viewOnceMessageV2.message);
        if (messageContent.documentWithCaptionMessage?.message) return checkContext(messageContent.documentWithCaptionMessage.message);

        return (
            messageContent.extendedTextMessage?.contextInfo ||
            messageContent.imageMessage?.contextInfo ||
            messageContent.videoMessage?.contextInfo ||
            messageContent.documentMessage?.contextInfo ||
            messageContent.audioMessage?.contextInfo ||
            messageContent.stickerMessage?.contextInfo ||
            null
        );
    };

    return checkContext(m);
}

/**
 * Detects the media type in a message (if any).
 * Returns a label string or null.
 */
export function detectMediaType(msg) {
    const m = msg.message;
    if (!m) return null;

    const checkType = (messageContent) => {
        if (!messageContent) return null;
        if (messageContent.ephemeralMessage?.message) return checkType(messageContent.ephemeralMessage.message);
        if (messageContent.viewOnceMessage?.message) return checkType(messageContent.viewOnceMessage.message);
        if (messageContent.viewOnceMessageV2?.message) return checkType(messageContent.viewOnceMessageV2.message);
        if (messageContent.documentWithCaptionMessage?.message) return checkType(messageContent.documentWithCaptionMessage.message);

        if (messageContent.audioMessage || messageContent.pttMessage) return '[Voice Note]';
        if (messageContent.videoMessage) return '[Video]';
        if (messageContent.stickerMessage) return '[Sticker]';
        if (messageContent.imageMessage) return '[Photo]';
        if (messageContent.documentMessage) return '[Document]';

        return null;
    };

    return checkType(m);
}

/**
 * Extracts quoted message text (if replying to a message).
 */
export function extractQuotedText(msg) {
    const ctx = getContextInfo(msg);
    if (!ctx?.quotedMessage) return null;
    return getMessageText(ctx.quotedMessage) || null;
}

/**
 * Returns the JID of the user who sent the message being quoted.
 */
export function getQuotedSenderJid(msg) {
    const ctx = getContextInfo(msg);
    if (!ctx?.participant) return null;
    return ctx.participant;
}

/**
 * Returns the resolved display name of the user who sent the quoted message.
 */
export function getQuotedDisplayName(msg) {
    const jid = getQuotedSenderJid(msg);
    if (!jid) return null;
    return resolveJidToName(jid);
}

/**
 * Returns the normalized sender's JID from a message (strips device IDs and fixes legacy domains).
 * In groups, this is the participant. In DMs, it's the remoteJid.
 */
export function getSenderJid(msg) {
    const chatJid = msg.key.remoteJid;
    let rawJid = '';

    if (chatJid?.endsWith('@g.us')) {
        rawJid = msg.key.participant || '';
    } else {
        rawJid = chatJid || '';
    }

    if (!rawJid) return '';

    // Split into number and domain
    const parts = rawJid.split('@');
    if (parts.length !== 2) return rawJid;

    // Strip device ID (e.g., 94777978731:35 -> 94777978731)
    const number = parts[0].split(':')[0];

    // Normalize legacy WhatsApp domain (@c.us -> @s.whatsapp.net)
    const domain = parts[1] === 'c.us' ? 's.whatsapp.net' : parts[1];

    return `${number}@${domain}`;
}

/**
 * Resolves a human-readable display name for a JID.
 * Priority: CONTACT_NAMES config > pushName > phone number
 */
export function getDisplayName(msg) {
    const jid = getSenderJid(msg);
    if (settings.CONTACT_NAMES[jid]) return settings.CONTACT_NAMES[jid];
    if (msg.pushName) return msg.pushName;
    return jid.split('@')[0];
}

/**
 * Gets the group subject (name) if it is a group chat.
 * Falls back to the JID if the name cannot be fetched.
 */
export async function getGroupName(jid) {
    if (!sock || !jid.endsWith('@g.us')) return jid;
    try {
        const metadata = await sock.groupMetadata(jid);
        return metadata.subject || jid;
    } catch {
        return jid;
    }
}

/**
 * Gets a specific participant's display name from live group metadata.
 * This queries the server directly rather than relying on the local cache.
 * @param {string} groupJid - The group JID
 * @param {string} participantJid - The participant's JID to look up
 * @returns {Promise<string|null>} The participant's name or null if not found
 */
export async function getGroupParticipantName(groupJid, participantJid) {
    if (!sock || !groupJid.endsWith('@g.us')) return null;
    try {
        const metadata = await sock.groupMetadata(groupJid);
        const cleanTarget = participantJid.split('@')[0].split(':')[0];
        for (const p of metadata.participants) {
            const cleanP = p.id.split('@')[0].split(':')[0];
            const cleanLid = p.lid ? p.lid.split('@')[0].split(':')[0] : null;
            if (cleanP === cleanTarget || (cleanLid && cleanLid === cleanTarget)) {
                // Use notify (push name) if available, otherwise fall back to the JID
                return p.notify || p.verifiedName || null;
            }
        }
    } catch (e) {
        log.debug(`Failed to get participant name from group metadata: ${e.message}`);
    }
    return null;
}

const lastGroupSync = new Map(); // groupJid -> timestamp

/**
 * Syncs group participants (JIDs, LIDs, and names) into cache.
 * Uses a 10-minute cooldown per group to prevent network/rate-limit overhead.
 * @param {string} groupJid - The group JID
 */
export async function syncGroupParticipants(groupJid) {
    if (!sock || !groupJid.endsWith('@g.us')) return;
    
    const now = Date.now();
    const lastSync = lastGroupSync.get(groupJid) || 0;
    if (now - lastSync < 10 * 60 * 1000) {
        return; // Cooldown active
    }
    lastGroupSync.set(groupJid, now);

    try {
        const metadata = await sock.groupMetadata(groupJid);
        log.system(`[Sync] Syncing ${metadata.participants.length} participants for group: ${metadata.subject}`);
        for (const p of metadata.participants) {
            const name = p.notify || p.verifiedName || p.name;
            if (name) {
                cacheJidName(p.id, name);
                if (p.lid) {
                    cacheJidName(p.lid, name);
                }
            }
            // Only cache LID→JID if the target is a real phone JID, not another LID
            if (p.lid && !p.id.endsWith('@lid')) {
                cacheLidToJid(p.lid, p.id);
            }
        }
    } catch (e) {
        log.debug(`Failed to sync group participants for ${groupJid}: ${e.message}`);
    }
}

/**
 * Sends a text message to a chat.
 */
export async function sendMessage(jid, text, options = {}) {
    if (!sock) throw new Error('WhatsApp not connected');
    const result = await sock.sendMessage(jid, { text }, options);

    // Cache the message ID to prevent processing it in the message handler
    if (result && result.key && result.key.id) {
        sentMessageIds.add(result.key.id);

        // Cap the cache size to prevent memory leaks
        if (sentMessageIds.size > 2000) {
            const arr = Array.from(sentMessageIds);
            sentMessageIds.clear();
            arr.slice(1000).forEach(id => sentMessageIds.add(id));
        }
    }
    return result;
}

/**
 * Sends a document (e.g. text file) to a chat.
 */
export async function sendDocument(jid, buffer, fileName, caption = '') {
    if (!sock) throw new Error('WhatsApp not connected');
    const result = await sock.sendMessage(jid, {
        document: buffer,
        mimetype: 'text/markdown',
        fileName: fileName,
        caption: caption
    });

    if (result && result.key && result.key.id) {
        sentMessageIds.add(result.key.id);
        if (sentMessageIds.size > 2000) {
            const arr = Array.from(sentMessageIds);
            sentMessageIds.clear();
            arr.slice(1000).forEach(id => sentMessageIds.add(id));
        }
    }
    return result;
}

/**
 * Sends a video or GIF to a chat.
 * We provide a minimal jpegThumbnail to prevent Baileys from spawning
 * ffmpeg (which causes a flashing terminal window on Windows).
 */
// Minimal 1x1 white JPEG (smallest valid JPEG possible)
const EMPTY_THUMB = Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMCwsKCwsM' +
    'DhEQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQU' +
    'FBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/' +
    'EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AKwA//9k=',
    'base64'
);

export async function sendVideo(jid, videoPath, caption = '', options = {}) {
    if (!sock) throw new Error('WhatsApp not connected');
    const video = fs.readFileSync(videoPath);
    const result = await sock.sendMessage(jid, {
        video,
        caption,
        gifPlayback: options.gifPlayback || false,
        jpegThumbnail: EMPTY_THUMB
    }, options);

    if (result && result.key && result.key.id) {
        sentMessageIds.add(result.key.id);
        if (sentMessageIds.size > 2000) {
            const arr = Array.from(sentMessageIds);
            sentMessageIds.clear();
            arr.slice(1000).forEach(id => sentMessageIds.add(id));
        }
    }
    return result;
}

/**
 * Sends an image message to a chat.
 */
export async function sendImage(jid, imagePath, caption = '', options = {}) {
    if (!sock) throw new Error('WhatsApp not connected');
    const image = fs.readFileSync(imagePath);
    const result = await sock.sendMessage(jid, { image, caption }, options);

    if (result && result.key && result.key.id) {
        sentMessageIds.add(result.key.id);

        if (sentMessageIds.size > 2000) {
            const arr = Array.from(sentMessageIds);
            sentMessageIds.clear();
            arr.slice(1000).forEach(id => sentMessageIds.add(id));
        }
    }
    return result;
}

/**
 * Checks if a message ID was sent by the bot itself.
 */
export function isSentByMe(id) {
    return sentMessageIds.has(id);
}

/**
 * Simulates typing presence before sending a reply.
 * @param {string} jid - Chat JID
 * @param {number} durationMs - How long to show "typing..." (ms)
 */
export async function simulateTyping(jid, durationMs) {
    if (!sock) return;
    try {
        await sock.sendPresenceUpdate('composing', jid);
        await new Promise(resolve => setTimeout(resolve, durationMs));
        await sock.sendPresenceUpdate('paused', jid);
    } catch {
        // Non-critical, ignore presence errors
    }
}

/**
 * Turns on the typing indicator indefinitely (non-blocking).
 * @param {string} jid - Chat JID
 */
export async function sendComposing(jid) {
    if (!sock) return;
    try {
        await sock.sendPresenceUpdate('composing', jid);
    } catch {
        // Non-critical
    }
}

/**
 * Turns off the typing indicator.
 * @param {string} jid - Chat JID
 */
export async function sendPaused(jid) {
    if (!sock) return;
    try {
        await sock.sendPresenceUpdate('paused', jid);
    } catch {
        // Non-critical
    }
}

/**
 * Marks a message as read.
 */
export async function markAsRead(msg) {
    if (!sock) return;
    try {
        await sock.readMessages([msg.key]);
    } catch {
        // Non-critical
    }
}

/**
 * Returns the bot's own JID (available after connection), normalized (no device ID).
 */
export function getBotJid() {
    if (!botJid) return null;
    const parts = botJid.split('@');
    if (parts.length !== 2) return botJid;

    const number = parts[0].split(':')[0];
    const domain = parts[1] === 'c.us' ? 's.whatsapp.net' : parts[1];

    return `${number}@${domain}`;
}

/**
 * Normalizes any phone number string to a standard JID (e.g. +94771234567 -> 94771234567@s.whatsapp.net).
 * Converts local 10-digit Sri Lankan numbers (starting with 0) to include the country code (94).
 */
export function normalizeNumberToJid(numberStr) {
    if (!numberStr) return null;
    let clean = numberStr.replace(/\D/g, ''); // Strip all non-digits
    
    // Convert 10-digit Sri Lankan numbers (e.g., 0771234567) to 94771234567
    if (clean.startsWith('0') && clean.length === 10) {
        clean = '94' + clean.slice(1);
    }
    
    if (clean.length >= 9 && clean.length <= 15) {
        return `${clean}@s.whatsapp.net`;
    }
    return null;
}

/**
 * Queries the WhatsApp server directly in real-time to fetch a JID's profile details.
 * Bypasses local databases and caches.
 */
export async function fetchWhatsAppProfile(jid) {
    if (!sock) throw new Error('WhatsApp not connected');
    const result = {
        exists: false,
        jid: jid,
        status: null,
        profilePictureUrl: null,
        isBusiness: false,
        businessDetails: null
    };

    try {
        const cleanJid = jid.split('@')[0];
        // Ensure JID has the correct domain suffix
        const fullJid = jid.includes('@') ? jid : `${cleanJid}@s.whatsapp.net`;
        result.jid = fullJid;

        // 1. Try onWhatsApp check (can be unreliable due to privacy settings)
        try {
            const onWhatsAppResult = await sock.onWhatsApp(cleanJid);
            if (onWhatsAppResult && onWhatsAppResult.length > 0 && onWhatsAppResult[0].exists) {
                result.exists = true;
                result.jid = onWhatsAppResult[0].jid;
            }
        } catch (e) {
            log.debug(`onWhatsApp check failed for ${cleanJid}: ${e.message}`);
        }

        // 2. Fetch About (Status) bio — try directly even if onWhatsApp failed
        try {
            const statusObj = await sock.fetchStatus(result.jid);
            if (statusObj && statusObj.status) {
                result.status = statusObj.status;
                result.exists = true; // If we got a status, the user definitely exists
            }
        } catch (e) {
            log.debug(`Failed to fetch status for ${result.jid}: ${e.message}`);
        }

        // 3. Fetch Profile Picture URL — try directly even if onWhatsApp failed
        try {
            const ppUrl = await sock.profilePictureUrl(result.jid, 'image');
            if (ppUrl) {
                result.profilePictureUrl = ppUrl;
                result.exists = true; // If we got a profile pic, the user definitely exists
            }
        } catch (e) {
            log.debug(`Failed to fetch profile picture for ${result.jid}: ${e.message}`);
        }

        // 4. Query Business Profile
        try {
            const biz = await sock.getBusinessProfile(result.jid);
            if (biz) {
                result.isBusiness = true;
                result.exists = true;
                result.businessDetails = {
                    description: biz.description || '',
                    category: biz.category || '',
                    email: biz.email || '',
                    website: biz.website?.[0] || ''
                };
            }
        } catch (e) {
            // Not a business or profile query unsupported/failed
        }

        return result;
    } catch (e) {
        log.error(`Error in fetchWhatsAppProfile for ${jid}: ${e.message}`);
        return result;
    }
}
