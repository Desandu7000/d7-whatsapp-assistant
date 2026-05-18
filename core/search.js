import { search, SafeSearchType } from 'duck-duck-scrape';
import * as log from './logger.js';

/**
 * Performs a web search using DuckDuckGo and returns a summary of the top results.
 * @param {string} query - The search query
 * @returns {Promise<string>} - Formatted search results
 */
export async function performWebSearch(query) {
    try {
        log.system(`Executing web search for: "${query}"`);
        const searchResults = await search(query, {
            safeSearch: SafeSearchType.OFF
        });

        if (!searchResults.results || searchResults.results.length === 0) {
            return `No internet search results found for "${query}".`;
        }

        // Take top 3 results
        const topResults = searchResults.results.slice(0, 3);

        let formatted = `[INTERNET SEARCH RESULTS FOR: "${query}"]\n\n`;
        topResults.forEach((res, i) => {
            formatted += `Result ${i + 1}:\nTitle: ${res.title}\nDescription: ${res.description}\n\n`;
        });

        log.debug(`Web search completed successfully.`);
        return formatted.trim();

    } catch (e) {
        log.error(`Web search failed: ${e.message}`);
        return `Internet search failed for "${query}". You must tell the user you could not search the web.`;
    }
}
