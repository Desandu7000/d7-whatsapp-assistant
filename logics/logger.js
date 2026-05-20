/**
 * Structured logging module for DΞV7 WhatsApp Assistant.
 * Outputs color-coded console logs and writes to persistent log files.
 * 
 * Log format:
 *   [CHAT]   sender: message     — Incoming/outgoing messages
 *   [AI]     response            — LLM-generated replies
 *   [SYSTEM] event/error         — System events and errors
 *   [CMD]    command execution    — Owner command activity
 */

import fs from 'fs';
import path from 'path';

const LOGS_DIR = './logs';

// ─── ANSI Color Codes ─────────────────────────────────────────────────
const COLORS = {
    cyan:    '\x1b[36m',
    magenta: '\x1b[35m',
    yellow:  '\x1b[33m',
    green:   '\x1b[32m',
    red:     '\x1b[31m',
    gray:    '\x1b[90m',
    reset:   '\x1b[0m',
    bold:    '\x1b[1m',
};

function ensureDir() {
    if (!fs.existsSync(LOGS_DIR)) {
        fs.mkdirSync(LOGS_DIR, { recursive: true });
    }
}

function timestamp() {
    return new Date().toLocaleString('en-GB', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false
    });
}

function writeToFile(filename, msg) {
    ensureDir();
    const line = `[${timestamp()}] ${msg}\n`;
    fs.appendFileSync(path.join(LOGS_DIR, filename), line, 'utf-8');
}

// ─── Public Logging Functions ─────────────────────────────────────────

/** Log an incoming or outgoing chat message */
export function chat(sender, message) {
    const msg = `[CHAT] ${sender}: ${message}`;
    console.log(`${COLORS.cyan}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}

/** Log an AI-generated response */
export function ai(response) {
    const msg = `[AI] ${response}`;
    console.log(`${COLORS.magenta}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}

/** Log a system event */
export function system(message) {
    const msg = `[SYSTEM] ${message}`;
    console.log(`${COLORS.green}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}

/** Log general info */
export function info(message) {
    const msg = `[INFO] ${message}`;
    console.log(`${COLORS.cyan}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}

/** Log a command execution */
export function cmd(message) {
    const msg = `[CMD] ${message}`;
    console.log(`${COLORS.yellow}${COLORS.bold}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}

/** Log a warning */
export function warn(message) {
    const msg = `[WARN] ${message}`;
    console.log(`${COLORS.yellow}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}

/** Log an error to both console and error.log with optional stack trace */
export function error(message, err = null) {
    let msg = `[ERROR] ${message}`;
    if (err && err.stack) {
        msg += `\n[STACK TRACE]\n${err.stack}`;
    } else if (err) {
        msg += `\n[DETAILS]\n${err}`;
    }
    
    console.error(`${COLORS.red}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
    writeToFile('error.log', msg);
}

/** Log debug info (gray, less prominent) */
export function debug(message) {
    const msg = `[DEBUG] ${message}`;
    console.log(`${COLORS.gray}[${timestamp()}] ${msg}${COLORS.reset}`);
}

/** Log a memory event (save, clear, summarize) */
export function memory(action, chatJid, details = '') {
    const msg = `[MEMORY] [${action.toUpperCase()}] ${chatJid} ${details}`.trim();
    console.log(`${COLORS.cyan}${COLORS.bold}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('memory.log', msg);
    writeToFile('activity.log', msg);
}

/** Log a lock state transition */
export function lock(action, chatJid, details = '') {
    const msg = `[LOCK] [${action.toUpperCase()}] ${chatJid} ${details}`.trim();
    console.log(`${COLORS.yellow}${COLORS.bold}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('lock.log', msg);
    writeToFile('activity.log', msg);
}

/** Log queue task executions */
export function queue(action, chatJid, details = '') {
    const msg = `[QUEUE] [${action.toUpperCase()}] ${chatJid} ${details}`.trim();
    console.log(`${COLORS.magenta}[${timestamp()}] ${msg}${COLORS.reset}`);
    writeToFile('activity.log', msg);
}
