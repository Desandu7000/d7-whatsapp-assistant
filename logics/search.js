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

        $('.result-link').each((i, el) => {
            const title = $(el).text().trim();
            let href = $(el).attr('href');
            
            const parentRow = $(el).closest('tr');
            const snippetRow = parentRow.next('tr');
            const snippet = snippetRow.find('.result-snippet').text().trim();

            if (href && href.includes('uddg=')) {
                const match = href.match(/uddg=([^&]+)/);
                if (match) {
                    try {
                        href = decodeURIComponent(match[1]);
                    } catch (e) {}
                }
            }
            
            if (title && snippet) {
                results.push({
                    title,
                    link: href || '',
                    snippet
                });
            }
        });

        if (results.length === 0) {
            return `No internet search results found for "${query}".`;
        }

        let formatted = `[INTERNET SEARCH RESULTS FOR: "${query}"]\n\n`;
        results.slice(0, 3).forEach((res, i) => {
            formatted += `Result ${i + 1}:\nTitle: ${res.title}\nDescription: ${res.snippet}\nSource URL: ${res.link}\n\n`;
        });

        log.debug(`Web search completed successfully.`);
        return formatted.trim();

    } catch (e) {
        log.error(`Web search failed: ${e.message}`);
        return `[SYSTEM ERROR: Web search failed because the internet connection is dead/offline. There is absolutely no web access. You must inform the user about this in your signature witty/sassy DΞV7 style, stating that the connection is dead and we are stuck on local mode until D7 decide to reboot his connection.
- If the sender is Desandu: reply using the exact style "Yo Desandu! The internet is dead right now. 🌍❌🔒 No live data means no search results for the ${query} or anything else. We're stuck on local mode until D7 decides to reboot his connection. 😏⚡" (adjusting the topic "${query}" if needed to read naturally, and greeting them with "Yo Desandu!").
- If the sender is anyone else: reply with "No internet access here. We're running fully offline on D7's machine right now. 🌍❌🔒".]`;
    }
}
