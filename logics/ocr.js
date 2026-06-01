import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import Tesseract from 'tesseract.js';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');
import * as log from './logger.js';
import pino from 'pino';
import { getContextInfo } from './whatsapp.js';

const TEMP_DIR = path.resolve('downloads');

// Ensure downloads directory exists
if (!fs.existsSync(TEMP_DIR)) {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
}

/**
 * Extracts text from an image or PDF message using OCR / PDF parsing.
 * @param {Object} msg - The raw Baileys message object
 * @param {Object} sock - The Baileys socket instance (needed for reuploadRequest if media expired)
 * @returns {Promise<string|null>} - Extracted text or null if no media/failed
 */
export async function processMedia(msg, sock) {
    const m = msg.message;
    if (!m) return null;

    let isImage = false;
    let isPdf = false;
    let targetMsg = msg;

    const checkMediaType = (messageContent) => {
        if (!messageContent) return null;
        if (messageContent.ephemeralMessage?.message) return checkMediaType(messageContent.ephemeralMessage.message);
        if (messageContent.viewOnceMessage?.message) return checkMediaType(messageContent.viewOnceMessage.message);
        if (messageContent.viewOnceMessageV2?.message) return checkMediaType(messageContent.viewOnceMessageV2.message);
        if (messageContent.documentWithCaptionMessage?.message) return checkMediaType(messageContent.documentWithCaptionMessage.message);

        if (messageContent.imageMessage) {
            return { isImage: true, msgContent: messageContent };
        }
        if (messageContent.documentMessage) {
            const doc = messageContent.documentMessage;
            if (doc.mimetype === 'application/pdf') {
                return { isPdf: true, msgContent: messageContent };
            }
        }
        return null;
    };

    // 1. Check if the message itself is a media message
    let mediaInfo = checkMediaType(m);
    if (mediaInfo) {
        isImage = mediaInfo.isImage;
        isPdf = mediaInfo.isPdf;
        targetMsg = msg;
    } else {
        // 2. Check if the message quotes a media message
        const ctx = getContextInfo(msg);
        if (ctx?.quotedMessage) {
            mediaInfo = checkMediaType(ctx.quotedMessage);
            if (mediaInfo) {
                isImage = mediaInfo.isImage;
                isPdf = mediaInfo.isPdf;
                targetMsg = { message: mediaInfo.msgContent };
            }
        }
    }

    if (!isImage && !isPdf) {
        return null; // Not a media message
    }

    // Ensure we use the correct wrapped object for download
    msg = targetMsg;

    log.system(`[OCR] Detected ${isImage ? 'image' : 'PDF'} for processing...`);

    let buffer;
    try {
        buffer = await downloadMediaMessage(
            msg,
            'buffer',
            {},
            {
                logger: pino({ level: 'silent' }),
                reuploadRequest: sock.updateMediaMessage
            }
        );
    } catch (err) {
        log.error(`[OCR] Failed to download media: ${err.message}`);
        return null;
    }

    if (!buffer) return null;

    const fileExt = isPdf ? '.pdf' : '.jpg';
    const fileName = `media_${crypto.randomBytes(8).toString('hex')}${fileExt}`;
    const filePath = path.join(TEMP_DIR, fileName);

    try {
        // Save buffer to temporary file
        fs.writeFileSync(filePath, buffer);
        log.system(`[OCR] Saved temporary media to ${filePath}`);

        let extractedText = '';

        if (isImage) {
            log.system(`[OCR] Running Tesseract OCR on image...`);
            const { data: { text } } = await Tesseract.recognize(filePath, 'eng', {
                logger: m => { } // Suppress noisy logs
            });
            extractedText = text;
        } else if (isPdf) {
            log.system(`[OCR] Running PDF Parse on document...`);
            const pdfData = await pdfParse(buffer);
            extractedText = pdfData.text;
        }

        extractedText = extractedText.trim();

        if (extractedText) {
            log.system(`[OCR] Extraction successful. Length: ${extractedText.length} characters.`);
            return extractedText;
        } else {
            log.system(`[OCR] Extraction completed but no text was found.`);
            return null;
        }

    } catch (err) {
        log.error(`[OCR] Processing error: ${err.message}`);
        return null;
    }
}
