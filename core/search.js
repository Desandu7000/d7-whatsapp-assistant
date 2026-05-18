import google from 'googlethis';
import * as log from './logger.js';

/**
 * Performs a web search using Google and returns a summary of the top results.
 * @param {string} query - The search query
 * @returns {Promise<string>} - Formatted search results
 */
export async function performWebSearch(query) {
    try {
        log.system(`Executing Google search for: "${query}"`);
        const options = {
            page: 0, 
            safe: false, 
            additional_params: {
                hl: 'en'
            }
        };

        const searchResults = await google.search(query, options);

        if (!searchResults.results || searchResults.results.length === 0) {
            return `No internet search results found for "${query}".`;
        }

        // Take top 3 results
        const topResults = searchResults.results.slice(0, 3);
        
        let formatted = `[INTERNET SEARCH RESULTS FOR: "${query}"]\n\n`;
        topResults.forEach((res, i) => {
            formatted += `Result ${i + 1}:\nTitle: ${res.title}\nDescription: ${res.description}\n\n`;
        });

        // Also append the featured snippet/knowledge panel if google found one directly
        if (searchResults.knowledge_panel && searchResults.knowledge_panel.title) {
            formatted += `[KNOWLEDGE PANEL]: ${searchResults.knowledge_panel.title} - ${searchResults.knowledge_panel.description}\n\n`;
        } else if (searchResults.dictionary) {
            formatted += `[DICTIONARY DEFINITION]: ${searchResults.dictionary.word} - ${searchResults.dictionary.phonetic}\n${searchResults.dictionary.definitions.join(' | ')}\n\n`;
        } else if (searchResults.translation) {
            formatted += `[TRANSLATION]: ${searchResults.translation.source_text} -> ${searchResults.translation.target_text}\n\n`;
        }

        log.debug(`Web search completed successfully.`);
        return formatted.trim();

    } catch (e) {
        log.error(`Web search failed: ${e.message}`);
        return `Internet search failed for "${query}". You must tell the user you could not search the web.`;
    }
}
