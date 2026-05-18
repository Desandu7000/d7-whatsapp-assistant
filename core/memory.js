/**
 * Filesystem-based conversation memory for DΞV7.
 * 
 * Architecture preserved from v1.x:
 *   - memory/{contact}.txt       — Active dialogue history
 *   - memory/archive/{contact}_{timestamp}.txt — Soft-deleted archives
 * 
 * Each memory file stores clean dialogue pairs:
 *   <user message>
 *   DΞV7: <assistant reply>
 */

import fs from 'fs';
import path from 'path';
import * as log from './logger.js';

const MEMORY_DIR = './memory';
const ARCHIVE_DIR = path.join(MEMORY_DIR, 'archive');

// ─── Helpers ──────────────────────────────────────────────────────────

/** Sanitize a string for use as a filename */
function sanitizeFilename(name) {
    return name.replace(/[\\/*?:"<>|]/g, '').trim();
}

/** Get the memory file path for a contact */
function memoryPath(contactName) {
    return path.join(MEMORY_DIR, `${sanitizeFilename(contactName)}.txt`);
}

// ─── Public API ───────────────────────────────────────────────────────

/**
 * Appends the last exchange (user message + bot reply) to persistent memory.
 * Extracts only the last user-facing line from history to avoid storing duplicates.
 */
export function appendToMemory(contactName, lastUserMessage, reply) {
    fs.mkdirSync(MEMORY_DIR, { recursive: true });
    const filepath = memoryPath(contactName);

    // Strip prefix from reply before storing
    let cleanReply = reply.trim();
    const prefixes = ['[DΞV7-V2]: ', '[DΞV7-V2]:', '[DΞV7]: ', '[DΞV7]:', 'DΞV7: ', 'DΞV7:'];
    for (const prefix of prefixes) {
        if (cleanReply.startsWith(prefix)) {
            cleanReply = cleanReply.slice(prefix.length).trim();
            break;
        }
    }

    let content = '';
    if (lastUserMessage) {
        content += `${contactName}: ${lastUserMessage}\n`;
    }
    content += `DΞV7-V2: ${cleanReply}\n\n`;

    fs.appendFileSync(filepath, content, 'utf-8');
    log.debug(`Memory updated for ${contactName}`);
}

/**
 * Retrieves the last N lines of memory for a contact.
 * Returns empty string if no memory exists.
 */
export function getMemory(contactName, lines = 15) {
    const filepath = memoryPath(contactName);

    if (!fs.existsSync(filepath)) return '';

    try {
        const content = fs.readFileSync(filepath, 'utf-8');
        const allLines = content.split('\n');
        return allLines.slice(-lines).join('\n').trim();
    } catch {
        return '';
    }
}

/**
 * Reads the full memory file content for a contact.
 * Returns null if no memory exists.
 */
export function readMemory(contactName) {
    const filepath = memoryPath(contactName);

    if (!fs.existsSync(filepath)) return null;

    try {
        return fs.readFileSync(filepath, 'utf-8').trim();
    } catch {
        return null;
    }
}

/**
 * Soft-deletes memory by archiving it with a timestamp.
 * The file is moved to memory/archive/, never permanently deleted.
 * Returns true if archived, false if no memory existed.
 */
export function clearMemory(contactName) {
    const filepath = memoryPath(contactName);

    if (!fs.existsSync(filepath)) return false;

    fs.mkdirSync(ARCHIVE_DIR, { recursive: true });

    const safeName = sanitizeFilename(contactName);
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const archivePath = path.join(ARCHIVE_DIR, `${safeName}_${ts}.txt`);

    fs.renameSync(filepath, archivePath);
    log.system(`Memory archived for ${contactName} -> ${archivePath}`);
    return true;
}
