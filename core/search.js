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

        const url = `https://lite.duckduckgo.com/lite/`;
        const response = await axios.post(url, `q=${encodeURIComponent(query)}`, {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
            },
            timeout: 8000 // Prevent hanging!
        });

        const $ = cheerio.load(response.data);
        const results = [];
        
        const titles = [];
        const snippets = [];
        
        $('.result-title').each((i, el) => titles.push($(el).text().trim()));
        $('.result-snippet').each((i, el) => snippets.push($(el).text().trim()));

        for (let i = 0; i < 3; i++) {
            if (snippets[i]) {
                results.push({ 
                    title: titles[i] || 'Unknown Title', 
                    snippet: snippets[i] 
                });
            }
        }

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
