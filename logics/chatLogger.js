/**
 * DΞV7 Chat Logger
 *
 * Stores per-chat conversation logs to disk under logs/chat_logs/.
 * One plain-text file per chat JID. Each entry is:
 *   [YYYY-MM-DD HH:MM:SS] SenderName: message
 *
 * Retention: If the log file is older than 1 month, it is wiped on
 * the next write (so the file is restarted fresh, not deleted).
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CHAT_LOG_DIR = path.join(__dirname, '..', 'logs', 'chat_logs');
const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/** Ensure the chat_logs directory exists */
function ensureDir() {
    if (!fs.existsSync(CHAT_LOG_DIR)) {
        fs.mkdirSync(CHAT_LOG_DIR, { recursive: true });
    }
}

/**
 * Sanitise a chat JID so it can be safely used as a filename.
 * e.g. "120363418483655429@g.us" → "120363418483655429_g.us"
 */
function jidToFilename(chatJid) {
    return chatJid.replace(/[^a-zA-Z0-9_\-.]/g, '_');
}

/** Return the absolute path to a chat's log file */
export function getChatLogPath(chatJid) {
    ensureDir();
    return path.join(CHAT_LOG_DIR, `${jidToFilename(chatJid)}.md`);
}

/**
 * If the log file exists and its last-modified time is older than 1 month,
 * wipe it so logging starts fresh.
 */
function rotateIfExpired(logPath) {
    if (!fs.existsSync(logPath)) return;
    try {
        const stat = fs.statSync(logPath);
        const ageMs = Date.now() - stat.mtimeMs;
        if (ageMs > ONE_MONTH_MS) {
            fs.writeFileSync(logPath, '', 'utf8');
        }
    } catch (_) { /* ignore stat errors */ }
}

/**
 * Append one message to the chat log.
 * @param {string} chatJid    - The chat/group JID
 * @param {string} sender     - Display name of the sender
 * @param {string} message    - The message text (can be multi-line)
 */
export function appendChatLog(chatJid, sender, message) {
    try {
        ensureDir();
        const logPath = getChatLogPath(chatJid);
        rotateIfExpired(logPath);

        const now = new Date();
        const ts = now.toLocaleString('en-GB', {
            timeZone: 'Asia/Colombo',
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hour12: false
        }).replace(',', '');

        // Collapse newlines in the message to keep logs readable line-by-line
        const singleLine = (message || '').replace(/\r?\n/g, ' ↵ ');
        const entry = `[${ts}] ${sender}: ${singleLine}\n`;

        fs.appendFileSync(logPath, entry, 'utf8');
    } catch (e) {
        // Non-fatal — never let logging crash the bot
        console.error(`[chatLogger] Failed to append log for ${chatJid}: ${e.message}`);
    }
}

/**
 * Return an array of { chatJid, filename, sizeBytes, lastModified } for every
 * saved chat log, sorted newest-first.
 */
export function listChatLogs() {
    ensureDir();
    try {
        const files = fs.readdirSync(CHAT_LOG_DIR).filter(f => f.endsWith('.md'));
        return files
            .map(f => {
                const fullPath = path.join(CHAT_LOG_DIR, f);
                const stat = fs.statSync(fullPath);
                // Reverse the filename sanitisation to reconstruct the JID (best-effort)
                const chatJid = f
                    .replace(/\.md$/, '')
                    .replace(/_g_us$/, '@g.us')
                    .replace(/_s_whatsapp_net$/, '@s.whatsapp.net')
                    .replace(/_lid$/, '@lid');
                return {
                    chatJid,
                    filename: f,
                    sizeBytes: stat.size,
                    lastModified: stat.mtime
                };
            })
            .sort((a, b) => b.lastModified - a.lastModified);
    } catch (e) {
        console.error(`[chatLogger] Failed to list chat logs: ${e.message}`);
        return [];
    }
}

/**
 * Read and return the full content of a chat log as a string.
 * Returns null if the file does not exist or is empty.
 * @param {string} chatJid
 */
export function readChatLog(chatJid) {
    ensureDir();
    const logPath = getChatLogPath(chatJid);
    if (!fs.existsSync(logPath)) return null;
    try {
        const content = fs.readFileSync(logPath, 'utf8');
        return content || null;
    } catch (e) {
        console.error(`[chatLogger] Failed to read log for ${chatJid}: ${e.message}`);
        return null;
    }
}
