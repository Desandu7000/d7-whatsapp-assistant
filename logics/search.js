import axios from 'axios';
import * as cheerio from 'cheerio';
import { SocksProxyAgent } from 'socks-proxy-agent';
import settings from '../config/settings.js';
import * as log from './logger.js';

// Full headers mimicking a real browser to bypass anti-bot blocks (e.g. 202 status codes)
const FULL_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Connection': 'keep-alive',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Ch-Ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"Windows"',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1'
};

const BOT_USER_AGENT = 'Eva-Bot/1.0.0-pre1 (desandu@example.com)';

/**
 * Checks if a search query contains sensitive keywords or patterns
 * that warrant routing through the Tor proxy for privacy.
 * 
 * @param {string} query - The search query to analyze
 * @returns {boolean} - True if query is sensitive/retrieval task
 */
function isSensitiveQuery(query) {
    const q = query.toLowerCase();
    const sensitiveKeywords = [
        'exploit', 'bypass', 'leak', 'hacked', 'hack', 'cve', 'vulnerability',
        'torrent', 'onion', 'tor', 'private', 'anonymous', 'credential',
        'password', 'auth', 'shadow', 'db', 'database dump',
        'crypto', 'bitcoin', 'ethereum', 'wallet', 'pirate', 'keygen',
        'adult', 'nsfw', 'vpn', 'proxy', 'ip address', 'whois', 'lookup',
        'dox', 'ssn', 'identity', 'financial', 'bank'
    ];
    const hasSensitiveKeyword = sensitiveKeywords.some(keyword => q.includes(keyword));
    const emailRegex = /[\w.-]+@[\w.-]+\.\w+/;
    const ipRegex = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
    return hasSensitiveKeyword || emailRegex.test(q) || ipRegex.test(q);
}

/**
 * Sanitizes and normalizes the search query to prevent triggering DuckDuckGo's 
 * bot detection filters. Strips advanced search operators like site:, OR/AND, and quotes.
 * 
 * @param {string} query - The raw input query string
 * @returns {string} - The cleaned human-like plain keyword search query
 */
function cleanQuery(query) {
    if (!query) return '';
    let q = query;
    
    // 1. Remove "site:xxx"
    q = q.replace(/site:\s*[^\s]+/gi, '');
    
    // 2. Remove "filetype:xxx" or "ext:xxx"
    q = q.replace(/(?:filetype|ext):\s*[^\s]+/gi, '');
    
    // 3. Remove double quotes
    q = q.replace(/"/g, ' ');
    
    // 4. Remove standalone OR, AND, NOT (case-insensitive) and replace with space
    q = q.replace(/\b(?:OR|AND|NOT)\b/g, ' ');
    
    // 5. Remove any other typical search operators/symbols that trigger bots (like colon, minus, plus when standalone)
    q = q.replace(/[:+\-]/g, ' ');
    
    // 6. Normalize whitespace
    q = q.replace(/\s+/g, ' ').trim();
    
    return q;
}

/**
 * Multi-Source Web Search Engine
 * Combines reliable APIs (Wikipedia & DDG Instant) with fallback HTML scrapers.
 */
export async function performWebSearch(query) {
    const isTorEnabled = settings.TOR_ENABLED;
    const torProxyUrl = settings.TOR_PROXY_URL;
    const sensitive = isSensitiveQuery(query);
    
    // Clean and normalize the query for request stability
    const searchQuery = cleanQuery(query) || query;
    log.system(`[Search Router] Original Query: "${query}" | Cleaned Query: "${searchQuery}"`);
    
    let agent = null;
    if (sensitive && isTorEnabled && torProxyUrl) {
        log.system(`[Adaptive Router] Classified query as [SENSITIVE]. Routing scrapers via Tor SOCKS5 proxy.`);
        agent = new SocksProxyAgent(torProxyUrl);
    }

    let resultsText = `[INTERNET SEARCH RESULTS FOR: "${query}"]\n`;
    let foundResults = false;

    // 1. DuckDuckGo Instant Answer API (Primary Fact Base)
    try {
        log.system(`Executing DuckDuckGo Instant Answer API for: "${searchQuery}"`);
        const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(searchQuery)}&format=json`;
        
        // Construct API headers: merge JSON expectation with standard user agent
        const apiHeaders = { ...FULL_HEADERS, 'Accept': 'application/json', 'User-Agent': BOT_USER_AGENT };
        const reqOptions = { headers: apiHeaders, timeout: 5000 };
        if (agent) {
            reqOptions.httpAgent = agent;
            reqOptions.httpsAgent = agent;
        }

        const ddgRes = await axios.get(ddgUrl, reqOptions);
        
        if (ddgRes.data.AbstractText) {
            resultsText += `\n[DuckDuckGo Encyclopedia]\nTitle: ${ddgRes.data.Heading}\nAbstract: ${ddgRes.data.AbstractText}\nSource: ${ddgRes.data.AbstractURL}\n`;
            foundResults = true;
        }
        
        const related = ddgRes.data.RelatedTopics?.filter(t => t.Text).slice(0, 2);
        if (related && related.length > 0) {
            resultsText += `\n[Related Concepts]\n`;
            related.forEach((t, i) => {
                resultsText += `${i+1}. ${t.Text}\n`;
            });
            foundResults = true;
        }
    } catch (e) {
        log.warn(`DDG Instant API failed: ${e.message}`);
    }

    // 2. Wikipedia API (Deep Encyclopedic Fallback)
    try {
        log.system(`Executing Wikipedia API for: "${searchQuery}"`);
        const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQuery)}&utf8=&format=json`;
        const wikiRes = await axios.get(wikiUrl, { headers: { 'User-Agent': BOT_USER_AGENT }, timeout: 5000 });
        
        const wikiResults = wikiRes.data?.query?.search?.slice(0, 2);
        if (wikiResults && wikiResults.length > 0) {
            resultsText += `\n[Wikipedia Results]\n`;
            wikiResults.forEach((res, i) => {
                // Strip HTML tags from Wikipedia snippet
                const cleanSnippet = res.snippet.replace(/<[^>]+>/g, '');
                resultsText += `Result ${i+1}: ${res.title}\nSnippet: ${cleanSnippet}\nURL: https://en.wikipedia.org/wiki/${encodeURIComponent(res.title)}\n\n`;
            });
            foundResults = true;
        }
    } catch (e) {
        log.warn(`Wikipedia API failed: ${e.message}`);
    }

    // 3. Fallback: Direct Scraper (DuckDuckGo HTML GET)
    // Only run if APIs didn't yield robust results, or if it's sensitive (to force Tor testing)
    if (!foundResults || sensitive) {
        try {
            log.system(`Executing HTML Scraper fallback (GET html) for: "${searchQuery}"`);
            const scraperUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchQuery)}`;
            const reqOptions = {
                headers: FULL_HEADERS,
                timeout: 8000
            };
            if (agent) {
                reqOptions.httpAgent = agent;
                reqOptions.httpsAgent = agent;
            }

            const response = await axios.get(scraperUrl, reqOptions);
            const $ = cheerio.load(response.data);
            const scrapedResults = [];

            $('.result__body').each((i, el) => {
                const titleEl = $(el).find('.result__title a');
                const title = titleEl.text().trim();
                let href = titleEl.attr('href');
                const snippet = $(el).find('.result__snippet').text().trim();

                if (href && href.includes('uddg=')) {
                    const match = href.match(/uddg=([^&]+)/);
                    if (match) {
                        try { href = decodeURIComponent(match[1]); } catch (e) {}
                    }
                }
                if (title && snippet) {
                    scrapedResults.push({ title, link: href || '', snippet });
                }
            });

            if (scrapedResults.length > 0) {
                resultsText += `\n[Web Scraping Results]\n`;
                scrapedResults.slice(0, 3).forEach((res, i) => {
                    resultsText += `Result ${i+1}:\nTitle: ${res.title}\nDescription: ${res.snippet}\nSource URL: ${res.link}\n\n`;
                });
                foundResults = true;
            }
        } catch (scraperError) {
            log.warn(`HTML Scraper failed: ${scraperError.message}`);
        }
    }

    // 4. Ultimate Fallback / Dead Connection Handler
    if (!foundResults) {
        log.error(`All search vectors failed for "${query}". Returning Dead Connection error.`);
        return `[SYSTEM ERROR: Web search failed because the internet connection is dead/offline or search providers blocked the request. There is absolutely no web access. You must inform the user about this in your signature Eva style, stating that the connection is dead and we are stuck on local mode until D7 decides to reboot his connection.
- If the sender is Desandu: reply using the exact style "Yo Desandu! The internet is dead right now. 🌍❌🔒 No live data means no search results for the ${query} or anything else. We're stuck on local mode until D7 decides to reboot his connection. 😏⚡" (adjusting the topic "${query}" if needed to read naturally, and greeting them with "Yo Desandu!").
- If the sender is anyone else: reply with "No internet access here. We're running fully offline on D7's machine right now. 🌍❌🔒".]`;
    }

    return resultsText.trim();
}
