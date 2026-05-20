import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import pkgBaileys from '@whiskeysockets/baileys';
const { downloadMediaMessage } = pkgBaileys;
import Tesseract from 'tesseract.js';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');
import * as log from './logger.js';
import pino from 'pino';

const TEMP_DIR = path.resolve('temp_media');

// Ensure temp directory exists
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
    const msgType = Object.keys(msg.message || {})[0];
    
    // Support images and documents
    let isImage = false;
    let isPdf = false;

    if (msgType === 'imageMessage') {
        isImage = true;
    } else if (msgType === 'documentMessage') {
        const doc = msg.message.documentMessage;
        if (doc.mimetype === 'application/pdf') {
            isPdf = true;
        } else {
            return null; // Unsupported document type
        }
    } else if (msgType === 'extendedTextMessage' && msg.message.extendedTextMessage.contextInfo?.quotedMessage) {
        // Check if quoted message is an image or pdf
        const quoted = msg.message.extendedTextMessage.contextInfo.quotedMessage;
        if (quoted.imageMessage) {
            isImage = true;
            // To download quoted media, we need to wrap it in a mock message object
            msg = { message: quoted };
        } else if (quoted.documentMessage && quoted.documentMessage.mimetype === 'application/pdf') {
            isPdf = true;
            msg = { message: quoted };
        } else {
            return null;
        }
    } else {
        return null; // Not a media message
    }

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
                logger: m => {} // Suppress noisy logs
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
    } finally {
        // Cleanup temporary file
        if (fs.existsSync(filePath)) {
            try {
                fs.unlinkSync(filePath);
                log.system(`[OCR] Cleaned up temporary file ${fileName}`);
            } catch (cleanupErr) {
                log.error(`[OCR] Failed to delete temporary file ${fileName}: ${cleanupErr.message}`);
            }
        }
    }
}
