import axios from 'axios';
import * as cheerio from 'cheerio';
import { SocksProxyAgent } from 'socks-proxy-agent';
import settings from '../config/settings.js';
import * as log from './logger.js';

/**
 * Checks if a search query contains sensitive keywords or patterns
 * that warrant routing through the Tor proxy for privacy.
 * 
 * @param {string} query - The search query to analyze
 * @returns {boolean} - True if query is sensitive/retrieval task
 */
function isSensitiveQuery(query) {
    const q = query.toLowerCase();
    
    // Keywords triggering Tor routing
    const sensitiveKeywords = [
        'exploit', 'bypass', 'leak', 'hacked', 'hack', 'cve', 'vulnerability',
        'torrent', 'onion', 'tor', 'private', 'anonymous', 'credential',
        'password', 'auth', 'shadow', 'db', 'database dump',
        'crypto', 'bitcoin', 'ethereum', 'wallet', 'pirate', 'keygen',
        'adult', 'nsfw', 'vpn', 'proxy', 'ip address', 'whois', 'lookup',
        'dox', 'ssn', 'identity', 'financial', 'bank'
    ];

    // Check if the query contains any of the sensitive keywords
    const hasSensitiveKeyword = sensitiveKeywords.some(keyword => q.includes(keyword));

    // Or if the query contains personal data formats like emails or IP addresses
    const emailRegex = /[\w.-]+@[\w.-]+\.\w+/;
    const ipRegex = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
    const isRegSensitive = emailRegex.test(q) || ipRegex.test(q);

    return hasSensitiveKeyword || isRegSensitive;
}

/**
 * Performs a web search using a custom robust scraper (DuckDuckGo HTML)
 * Adaptive Networking: Intelligently routes sensitive queries through the Tor SOCKS5 proxy, 
 * while routing normal/public queries directly over high-speed clear-web.
 * 
 * @param {string} query - The search query
 * @returns {Promise<string>} - Formatted search results
 */
export async function performWebSearch(query) {
    const isTorEnabled = settings.TOR_ENABLED;
    const torProxyUrl = settings.TOR_PROXY_URL;

    // Adaptive Routing Classification
    const sensitive = isSensitiveQuery(query);
    let htmlData = null;
    let usedMethod = '';

    if (sensitive) {
        log.system(`[Adaptive Router] Classified query as [SENSITIVE/RETRIEVAL]. Routing via Tor SOCKS5 proxy.`);
        
        if (isTorEnabled && torProxyUrl) {
            const agent = new SocksProxyAgent(torProxyUrl);
            
            // 1. Try Tor Onion Search (native onion routing inside Tor)
            try {
                log.system(`Executing anonymous Tor Onion search for: "${query}"`);
                const onionUrl = `http://duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion/lite/`;
                const response = await axios.post(onionUrl, `q=${encodeURIComponent(query)}`, {
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
                    },
                    httpAgent: agent,
                    httpsAgent: agent,
                    timeout: 7000 // Onion sites can sometimes take a moment
                });
                htmlData = response.data;
                usedMethod = 'Tor Onion';
                log.debug(`Tor Onion search successful.`);
            } catch (onionError) {
                log.warn(`Tor Onion search failed/unreachable: ${onionError.message}. Trying Tor Clear-web...`);
            }

            // 2. Try Tor Clear-web Search (if onion fails but Tor is running)
            if (!htmlData) {
                try {
                    log.system(`Executing anonymous Tor Clear-web search for: "${query}"`);
                    const clearUrl = `https://lite.duckduckgo.com/lite/`;
                    const response = await axios.post(clearUrl, `q=${encodeURIComponent(query)}`, {
                        headers: {
                            'Content-Type': 'application/x-www-form-urlencoded',
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
                        },
                        httpAgent: agent,
                        httpsAgent: agent,
                        timeout: 7000
                    });
                    htmlData = response.data;
                    usedMethod = 'Tor Clear-web';
                    log.debug(`Tor Clear-web search successful.`);
                } catch (clearTorError) {
                    log.warn(`Tor Clear-web search failed: ${clearTorError.message}. Falling back to direct search...`);
                }
            }
        }
    } else {
        log.system(`[Adaptive Router] Classified query as [NORMAL/PUBLIC]. Routing via Direct Internet for speed.`);
    }

    // 3. Fallback / Direct Route (if normal query, or if Tor failed/is disabled)
    if (!htmlData) {
        try {
            log.system(`Executing direct clear-web search for: "${query}"`);
            const url = `https://lite.duckduckgo.com/lite/`;
            const response = await axios.post(url, `q=${encodeURIComponent(query)}`, {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
                },
                timeout: 8000
            });
            htmlData = response.data;
            usedMethod = sensitive ? 'Direct Clear-web (Tor Fallback)' : 'Direct Clear-web (Normal Route)';
            log.debug(`Direct clear-web search successful.`);
        } catch (directError) {
            log.error(`Direct clear-web search failed: ${directError.message}`);
            return `[SYSTEM ERROR: Web search failed because the internet connection is dead/offline. There is absolutely no web access. You must inform the user about this in your signature witty/sassy DΞV7 style, stating that the connection is dead and we are stuck on local mode until D7 decide to reboot his connection.
- If the sender is Desandu: reply using the exact style "Yo Desandu! The internet is dead right now. 🌍❌🔒 No live data means no search results for the ${query} or anything else. We're stuck on local mode until D7 decides to reboot his connection. 😏⚡" (adjusting the topic "${query}" if needed to read naturally, and greeting them with "Yo Desandu!").
- If the sender is anyone else: reply with "No internet access here. We're running fully offline on D7's machine right now. 🌍❌🔒".]`;
        }
    }

    // Parse results
    try {
        const $ = cheerio.load(htmlData);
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
            return `No internet search results found for "${query}" using ${usedMethod}.`;
        }

        let formatted = `[INTERNET SEARCH RESULTS (${usedMethod}) FOR: "${query}"]\n\n`;
        results.slice(0, 3).forEach((res, i) => {
            formatted += `Result ${i + 1}:\nTitle: ${res.title}\nDescription: ${res.snippet}\nSource URL: ${res.link}\n\n`;
        });

        log.debug(`Web search parsing completed successfully using ${usedMethod}.`);
        return formatted.trim();

    } catch (parseError) {
        log.error(`Failed to parse search results HTML: ${parseError.message}`);
        return `Failed to parse search results for "${query}".`;
    }
}
