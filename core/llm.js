/**
 * LM Studio integration module for DΞV7.
 * 
 * Communicates with LM Studio's OpenAI-compatible local API.
 * Replaces the old Ollama integration.
 * 
 * Endpoint: http://127.0.0.1:1234/v1/chat/completions
 * 
 * PROMPT LOADING FIX (v2.0):
 *   Old code referenced 3 separate files (system_prompt.txt, creator_note.txt,
 *   singlish_dictionary.txt) that no longer exist. The v2 system prompt
 *   already contains all sections unified in system_prompt_v2.txt.
 */

import axios from 'axios';
import settings from '../config/settings.js';
import { getMemory } from './memory.js';
import * as log from './logger.js';

/**
 * Generates an AI reply using LM Studio's OpenAI-compatible API.
 * 
 * @param {string} contactName  - Display name of the contact
 * @param {string} recentHistory - Formatted recent conversation lines
 * @returns {string} The generated reply with [DΞV7]: prefix
 */
export async function generateReply(contactName, recentHistory) {
    log.system(`Generating reply for: ${contactName}`);

    // Build user prompt with memory context
    let userPrompt = `You are currently chatting with: ${contactName}\n\n`;

    const pastMemory = getMemory(contactName, settings.MEMORY_LINES);
    if (pastMemory) {
        userPrompt += `--- Past Memory Context ---\n${pastMemory}\n\n`;
        log.debug(`Past memory loaded (${pastMemory.length} chars)`);
    }

    userPrompt += `--- Recent Conversation ---\n${recentHistory}\n\n`;
    userPrompt += `Now, respond naturally to ${contactName}'s last message as DΞV7. Use ONLY English or Singlish, never Sinhala.`;

    log.debug(`User prompt: ${userPrompt.length} chars`);
    log.debug(`Sending request to LM Studio: ${settings.LM_STUDIO_URL}`);

    try {
        const response = await axios.post(settings.LM_STUDIO_URL, {
            model: settings.LM_STUDIO_MODEL,
            messages: [
                { role: 'user', content: userPrompt }
            ],
            temperature: settings.LLM_TEMPERATURE,
            max_tokens: settings.LLM_MAX_TOKENS,
            top_p: settings.LLM_TOP_P,
            frequency_penalty: settings.LLM_FREQUENCY_PENALTY,
            presence_penalty: settings.LLM_PRESENCE_PENALTY,
            stream: false,
        }, {
            timeout: 120_000, // 2 minute timeout for slow models
        });

        let content = response.data?.choices?.[0]?.message?.content?.trim();

        if (!content) {
            log.warn('Empty response from LM Studio');
            return '[DΞV7-V2]: ...';
        }

        // Strip any prefix variant the model may have hallucinated
        // Prevents double-prefix bugs like [DΞV7]: [Dev7]: ...
        content = content.replace(/^\[?[Dd][Ee][Vv]7(?:-V2)?\]?:\s*/g, '').trim();
        content = content.replace(/^\[?D[ΞE]V7(?:-V2)?\]?:\s*/g, '').trim();

        // Enforce canonical prefix
        content = `[DΞV7-V2]: ${content}`;

        log.ai(content.length > 100 ? content.slice(0, 100) + '...' : content);
        return content;

    } catch (e) {
        if (e.code === 'ECONNREFUSED') {
            log.error('LM Studio is not running! Start it at http://127.0.0.1:1234');
        } else {
            log.error(`LLM request failed: ${e.message}`);
        }
        return '[DΞV7-V2]: ...';
    }
}
