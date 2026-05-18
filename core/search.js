import axios from 'axios';
import * as cheerio from 'cheerio';
import * as log from './logger.js';

/**
 * Performs a web search using a custom robust scraper (DuckDuckGo HTML)
 * @param {string} query - The search query
 * @returns {Promise<string>} - Formatted search results
 */
export async function performWebSearch(query) {
    try {
        log.system(`Executing custom robust web search for: "${query}"`);

        const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5'
            }
        });

        const $ = cheerio.load(response.data);
        const results = [];

        $('.result').each((i, el) => {
            if (i < 3) {
                const title = $(el).find('.result__title').text().trim();
                const snippet = $(el).find('.result__snippet').text().trim();
                if (title && snippet) {
                    results.push({ title, snippet });
                }
            }
        });

        if (results.length === 0) {
            return `No internet search results found for "${query}".`;
        }

        let formatted = `[INTERNET SEARCH RESULTS FOR: "${query}"]\n\n`;
        results.forEach((res, i) => {
            formatted += `Result ${i + 1}:\nTitle: ${res.title}\nDescription: ${res.snippet}\n\n`;
        });

        log.debug(`Web search completed successfully.`);
        return formatted.trim();

    } catch (e) {
        log.error(`Web search failed: ${e.message}`);
        return `Internet search failed for "${query}". You must tell the user you could not search the web.`;
    }
}
