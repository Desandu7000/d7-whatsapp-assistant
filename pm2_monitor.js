/**
 * PM2 Process Monitor & Fallback WhatsApp Responder for DΞV7 WhatsApp Assistant.
 * 
 * Functions:
 *   1. Polls the PM2 daemon to check status of "dev7-v4".
 *   2. If the main bot is offline/stopped, spins up a fallback WhatsApp socket.
 *   3. The fallback responder alerts the owner and auto-replies to users mentioning the bot that it is offline.
 *   4. Instantly shuts down the fallback socket when the main process comes back online/launching.
 */

import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';

import pino from 'pino';
import fs from 'fs';
import path from 'path';
import pm2 from 'pm2';
import settings from './config/settings.js';

const LOG_FILE = './logs/pm2_monitor.log';
const CHECK_INTERVAL_MS = 2500; // Check PM2 status every 2.5 seconds for instant failover/recovery

let fallbackSock = null;
let fallbackConnecting = false;
let lastStatus = null;
let lastRestartCount = null;
let ownerAlertedOffline = false;

const repliedOfflineJids = new Map(); // chatJid -> timestamp of last alert

function logStatus(msg) {
    const dir = path.dirname(LOG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const ts = new Date().toLocaleString('en-GB');
    const line = `[${ts}] ${msg}\n`;
    fs.appendFileSync(LOG_FILE, line, 'utf-8');
    console.log(`[PM2-MONITOR] ${msg}`);
}

/**
 * Starts the fallback WhatsApp responder to catch mentions while main process is offline.
 */
async function startFallbackSocket() {
    if (fallbackSock || fallbackConnecting) return;
    fallbackConnecting = true;
    logStatus('Starting Fallback WhatsApp Responder because main bot is offline...');

    try {
        const { state, saveCreds } = await useMultiFileAuthState(settings.SESSIONS_DIR);
        const { version } = await fetchLatestBaileysVersion();

        fallbackSock = makeWASocket({
            version,
            auth: state,
            logger: pino({ level: 'silent' }),
            browser: ['DΞV7 Assistant', 'Chrome', '120.0.0'],
            generateHighQualityLinkPreview: false,
            syncFullHistory: false,
        });

        fallbackSock.ev.on('connection.update', async (update) => {
            const { connection } = update;
            if (connection === 'open') {
                fallbackConnecting = false;
                logStatus('Fallback WhatsApp Responder is ONLINE and listening.');

                // Notify owner that the main process is offline and fallback is active
                if (!ownerAlertedOffline) {
                    try {
                        await fallbackSock.sendMessage(settings.OWNER_JID, {
                            text: `[DΞV7-V4.0]: 🚨 *SYSTEM CRASH!* Boss, my main neural link just went dark! 💀 Don't panic, my Fallback protocol is holding the line. Better check the PM2 logs though! 🛠️`
                        });
                        ownerAlertedOffline = true;
                        logStatus('Owner notified about offline status.');
                    } catch (e) {
                        logStatus(`Failed to send offline alert to owner: ${e.message}`);
                    }
                }
            }

            if (connection === 'close') {
                const reason = update.lastDisconnect?.error?.message || update.lastDisconnect?.error || 'Unknown';
                const statusCode = update.lastDisconnect?.error?.output?.statusCode || 'No status code';
                logStatus(`Fallback WhatsApp Responder connection closed. Reason: ${reason}, Code: ${statusCode}`);
                fallbackSock = null;
                fallbackConnecting = false;
            }
        });

        fallbackSock.ev.on('creds.update', saveCreds);

        fallbackSock.ev.on('messages.upsert', async ({ messages, type }) => {
            if (type !== 'notify') return;
            for (const msg of messages) {
                if (msg.key.fromMe) continue;

                // Extract message text (handling ephemeral messages too)
                let m = msg.message;
                if (m?.ephemeralMessage) {
                    m = m.ephemeralMessage.message;
                }
                const text = m?.conversation || 
                             m?.extendedTextMessage?.text || 
                             m?.imageMessage?.caption || 
                             '';
                const messageToCheck = text.toLowerCase();

                // Check if the bot is mentioned
                const botNames = settings.MENTION_TRIGGERS.map(t => t.toLowerCase());
                const isMentioned = botNames.some(trigger => messageToCheck.includes(trigger));

                if (isMentioned) {
                    const chatJid = msg.key.remoteJid;
                    const now = Date.now();
                    const lastReplied = repliedOfflineJids.get(chatJid) || 0;

                    // Only reply once every 5 minutes per chat to avoid spamming
                    if (now - lastReplied > 300000) {
                        repliedOfflineJids.set(chatJid, now);
                        logStatus(`Bot mentioned by ${msg.pushName || chatJid} while offline. Sending fallback response.`);
                        try {
                            await fallbackSock.sendMessage(chatJid, {
                                text: `[DΞV7-V4.0]: ⚠️ *SYSTEM OFFLINE!* \n\nMy main brain is currently offline taking a nap (or my Creator broke something). 🙄 Desandu has been notified. I'll be back online to roast you shortly! 💤`
                            });
                        } catch (e) {
                            logStatus(`Failed to send fallback response: ${e.message}`);
                        }
                    }
                }
            }
        });

    } catch (err) {
        logStatus(`Error starting fallback socket: ${err.message}`);
        fallbackConnecting = false;
        fallbackSock = null;
    }
}

/**
 * Shuts down the fallback WhatsApp socket so the main bot can connect.
 */
function stopFallbackSocket() {
    if (!fallbackSock) {
        fallbackConnecting = false;
        return;
    }
    logStatus('Stopping Fallback WhatsApp Responder because main bot is coming online...');
    try {
        fallbackSock.end(new Error('Main process online'));
        fallbackSock.ws.close();
    } catch (e) {
        // Ignore
    }
    fallbackSock = null;
    fallbackConnecting = false;
    ownerAlertedOffline = false; // Reset alert flag for next offline cycle
}

// ─── PM2 Monitoring Loop ──────────────────────────────────────────────

pm2.connect((err) => {
    if (err) {
        logStatus(`Failed to connect to PM2: ${err.message}`);
        process.exit(1);
    }

    logStatus('Connected to PM2 daemon. Monitoring DΞV7 process...');
    setInterval(monitorProcess, CHECK_INTERVAL_MS);
});

function monitorProcess() {
    pm2.list((err, list) => {
        if (err) {
            logStatus(`Error listing PM2 processes: ${err.message}`);
            return;
        }

        const botProcess = list.find(p => p.name === 'dev7-v4');

        if (!botProcess) {
            if (lastStatus !== 'NOT_FOUND') {
                logStatus('[WARN] DΞV7-V4 process not found in PM2 list!');
                lastStatus = 'NOT_FOUND';
            }
            startFallbackSocket();
            return;
        }

        const currentStatus = botProcess.pm2_env.status;
        const currentRestartCount = botProcess.pm2_env.restart_time;

        // Log status transitions
        if (lastStatus !== currentStatus) {
            logStatus(`[STATUS CHANGE] App: "${botProcess.name}" is now [${currentStatus.toUpperCase()}]`);
            lastStatus = currentStatus;
        }

        // Log restarts
        if (lastRestartCount !== null && currentRestartCount > lastRestartCount) {
            logStatus(`[ALERT] App "${botProcess.name}" restarted! Count: ${currentRestartCount} (Previous: ${lastRestartCount})`);
        }
        lastRestartCount = currentRestartCount;

        // Decision logic
        if (currentStatus === 'online' || currentStatus === 'launching') {
            stopFallbackSocket();
        } else {
            startFallbackSocket();
        }
    });
}
