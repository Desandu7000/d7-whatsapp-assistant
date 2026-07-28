import axios from 'axios';
import * as cheerio from 'cheerio';
import { SocksProxyAgent } from 'socks-proxy-agent';
import settings from '../config/settings.js';
import * as log from './logger.js';
import puppeteer from 'puppeteer';
import * as wa from './whatsapp.js';
import fs from 'fs';
import path from 'path';
import google from 'googlethis';

// Crawler User-Agents to bypass anti-bot blocks
const CRAWLER_USER_AGENTS = [
    'Mozilla/5.0 (compatible; Yahoo! Slurp; http://help.yahoo.com/help/us/ysearch/slurp)',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Mozilla/5.0 (compatible; DuckDuckBot-Https/1.1; +http://duckduckgo.com/duckduckbot.html)'
];

function getRandomCrawlerUserAgent() {
    // Return Yahoo! Slurp (the most whitelisted agent) 80% of the time, or fall back to other bots
    if (Math.random() < 0.8) {
        return CRAWLER_USER_AGENTS[0];
    }
    const idx = Math.floor(Math.random() * (CRAWLER_USER_AGENTS.length - 1)) + 1;
    return CRAWLER_USER_AGENTS[idx];
}

/**
 * Executes a GET request with header rotation, Yahoo! Slurp retry, and automatic Tor fallback on failure.
 */
async function fetchWithRetry(url, options = {}, forceTor = false, isRetryWithSlurp = false) {
    const isTorEnabled = settings.TOR_ENABLED;
    const torProxyUrl = settings.TOR_PROXY_URL;
    
    let agent = options.httpAgent || options.httpsAgent || null;
    if (forceTor && isTorEnabled && torProxyUrl) {
        log.system(`[Search Router] Routing request via Tor SOCKS5 Proxy for URL: ${url}`);
        agent = new SocksProxyAgent(torProxyUrl);
    }
    
    const userAgent = isRetryWithSlurp 
        ? CRAWLER_USER_AGENTS[0]
        : getRandomCrawlerUserAgent();
        
    const reqOptions = {
        ...options,
        headers: {
            'User-Agent': userAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1',
            ...(options.headers || {})
        },
        timeout: options.timeout || 8000
    };
    
    if (agent) {
        reqOptions.httpAgent = agent;
        reqOptions.httpsAgent = agent;
    }
    
    try {
        const res = await axios.get(url, reqOptions);
        // Explicitly check for DuckDuckGo anti-bot response page
        if (url.includes('duckduckgo.com') && res.status === 202) {
            throw new Error('DuckDuckGo anti-bot challenge (202)');
        }
        return res;
    } catch (err) {
        // Step 1: If we didn't try with Yahoo! Slurp yet, retry using it
        if (!isRetryWithSlurp && userAgent !== CRAWLER_USER_AGENTS[0]) {
            log.warn(`Request failed to ${url} (${err.message}). Retrying with Yahoo! Slurp...`);
            return await fetchWithRetry(url, options, forceTor, true);
        }
        // Step 2: If that also fails and Tor is enabled, retry via Tor
        if (!forceTor && isTorEnabled && torProxyUrl) {
            log.warn(`Request failed to ${url} (${err.message}). Retrying via Tor...`);
            return await fetchWithRetry(url, options, true, true);
        }
        throw err;
    }
}

/**
 * Strips HTML elements and extracts clean textual content from an article.
 */
function extractArticleText(html) {
    if (!html) return '';
    try {
        const $ = cheerio.load(html);
        
        // Remove non-content tags
        $('script, style, noscript, iframe, svg, header, footer, nav, aside, head, .comments, #comments, .ads, #ads').remove();
        
        // Find main content block
        let contentEl = $('article, main, [role="main"], .content, #content, .post-body, .article-body');
        if (contentEl.length === 0) {
            contentEl = $('body');
        }
        
        let paragraphs = [];
        contentEl.find('p, h1, h2, h3, h4, li').each((i, el) => {
            const txt = $(el).text().trim();
            if (txt.length > 20) {
                paragraphs.push(txt);
            }
        });
        
        if (paragraphs.length === 0) {
            const bodyText = contentEl.text().replace(/\s+/g, ' ').trim();
            return bodyText.slice(0, 1000);
        }
        
        return paragraphs.slice(0, 10).join('\n\n').slice(0, 1200);
    } catch (err) {
        log.error(`Error extracting article text: ${err.message}`);
        return '';
    }
}

/**
 * Last-resort headless browser search utilizing Puppeteer to bypass anti-bot blocks/CAPTCHAs.
 */
async function performSearchWithPuppeteer(searchQuery, useTor = false) {
    log.system(`[Puppeteer Scraper] Launching headless browser for query: "${searchQuery}" (Tor: ${useTor})`);
    
    const isTorEnabled = settings.TOR_ENABLED;
    const torProxyUrl = settings.TOR_PROXY_URL;
    const args = ['--no-sandbox', '--disable-setuid-sandbox'];
    
    if (useTor && isTorEnabled && torProxyUrl) {
        args.push(`--proxy-server=${torProxyUrl}`);
    }
    
    let browser;
    try {
        browser = await puppeteer.launch({
            headless: true,
            args
        });
        const page = await browser.newPage();
        
        // Emulate realistic user headers and viewport
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        await page.setViewport({ width: 1280, height: 800 });
        
        const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchQuery)}`;
        log.system(`[Puppeteer Scraper] Navigating to: ${url}`);
        
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 20000 });
        
        // Check if results are rendered
        try {
            await page.waitForSelector('.result__body', { timeout: 6000 });
        } catch (selectorErr) {
            log.warn(`[Puppeteer Scraper] .result__body not found immediately. Waiting passive Cloudflare solve...`);
            await new Promise(resolve => setTimeout(resolve, 5000));
        }

        const content = await page.content();
        const $ = cheerio.load(content);
        const results = [];
        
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
            if (title && snippet && href && href.startsWith('http')) {
                results.push({ title, link: href, snippet });
            }
        });
        
        log.system(`[Puppeteer Scraper] Scraped ${results.length} results.`);
        return results;
    } catch (err) {
        log.error(`[Puppeteer Scraper] Error during search: ${err.message}`);
        return [];
    } finally {
        if (browser) {
            try {
                await browser.close();
            } catch (closeErr) {
                log.error(`[Puppeteer Scraper] Error closing browser: ${closeErr.message}`);
            }
        }
    }
}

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
export async function performWebSearch(query, chatJid = null) {
    const sensitive = isSensitiveQuery(query);
    const useTor = sensitive && settings.TOR_ENABLED && settings.TOR_PROXY_URL;
    
    // Clean and normalize the query for request stability
    const searchQuery = cleanQuery(query) || query;
    log.system(`[Search Router] Original Query: "${query}" | Cleaned Query: "${searchQuery}"`);
    
    let resultsText = `[INTERNET SEARCH RESULTS FOR: "${query}"]\n`;
    let foundResults = false;
    const foundUrls = new Set();

    // Helper to log URL results
    function addUrlResult(title, link, snippet, sourceName) {
        if (!link || foundUrls.has(link)) return;
        foundUrls.add(link);
        resultsText += `\n[${sourceName}]\nTitle: ${title}\nDescription: ${snippet}\nSource URL: ${link}\n`;
        foundResults = true;
    }

    // 1. DuckDuckGo HTML Scraper (Primary General Web Search)
    try {
        log.system(`Executing DDG HTML Scraper for: "${searchQuery}"`);
        const scraperUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchQuery)}`;
        const response = await fetchWithRetry(scraperUrl, { timeout: 8000 }, useTor);
        const $ = cheerio.load(response.data);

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
            if (title && snippet && href && href.startsWith('http')) {
                addUrlResult(title, href, snippet, 'Web Search');
            }
        });
    } catch (scraperError) {
        log.warn(`DDG HTML Scraper failed: ${scraperError.message}`);
    }

    // 2. Wikipedia API (Deep Encyclopedic Search)
    try {
        log.system(`Executing Wikipedia API for: "${searchQuery}"`);
        const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(searchQuery)}&utf8=&format=json`;
        const wikiRes = await fetchWithRetry(wikiUrl, { timeout: 5000 }, useTor);
        
        const wikiResults = wikiRes.data?.query?.search?.slice(0, 2);
        if (wikiResults && wikiResults.length > 0) {
            wikiResults.forEach(res => {
                const cleanSnippet = res.snippet.replace(/<[^>]+>/g, '');
                const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(res.title)}`;
                addUrlResult(res.title, url, cleanSnippet, 'Wikipedia');
            });
        }
    } catch (e) {
        log.warn(`Wikipedia API failed: ${e.message}`);
    }

    // 2.5. StackOverflow Search (Developer Q&A)
    try {
        log.system(`Executing StackOverflow Search for: "${searchQuery}"`);
        const soUrl = `https://stackoverflow.com/search?q=${encodeURIComponent(searchQuery)}`;
        const soRes = await fetchWithRetry(soUrl, { timeout: 8000 }, useTor);
        const $ = cheerio.load(soRes.data);

        $('.s-post-summary, .question-summary').each((i, el) => {
            let titleEl = $(el).find('.s-post-summary--content-title a, .question-hyperlink');
            let title = titleEl.text().trim();
            let href = titleEl.attr('href');
            let snippet = $(el).find('.s-post-summary--content-excerpt, .excerpt').text().trim();
            
            if (title && href) {
                const url = href.startsWith('http') ? href : `https://stackoverflow.com${href}`;
                addUrlResult(title, url, snippet || 'StackOverflow discussion thread.', 'StackOverflow');
            }
        });
    } catch (e) {
        log.warn(`StackOverflow Search failed: ${e.message}`);
    }

    // 3. DuckDuckGo Instant Answer API (Primary Fact Base)
    try {
        log.system(`Executing DuckDuckGo Instant Answer API for: "${searchQuery}"`);
        const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(searchQuery)}&format=json`;
        
        const ddgRes = await fetchWithRetry(ddgUrl, {
            headers: { 'Accept': 'application/json' },
            timeout: 5000
        }, useTor);
        
        if (ddgRes.data.AbstractText) {
            addUrlResult(ddgRes.data.Heading || searchQuery, ddgRes.data.AbstractURL, ddgRes.data.AbstractText, 'DuckDuckGo Encyclopedia');
        }
        
        const related = ddgRes.data.RelatedTopics?.filter(t => t.Text).slice(0, 2);
        if (related && related.length > 0) {
            resultsText += `\n[Related Concepts (DuckDuckGo)]\n`;
            related.forEach((t, i) => {
                resultsText += `${i+1}. ${t.Text}\n`;
            });
            foundResults = true;
        }
    } catch (e) {
        log.warn(`DDG Instant API failed: ${e.message}`);
    }

    // 3.8. Puppeteer Fallback (last resort for CAPTCHAs)
    if (foundUrls.size === 0) {
        if (chatJid) {
            try {
                await wa.sendMessage(chatJid, `🤖 *[Eva-pre4] CAPTCHA DETECTED!* I'm launching a headless browser to solve the block. This might take a few seconds... Hang tight! 🤫💅🏼`);
            } catch (sendErr) {
                log.error(`Failed to send CAPTCHA alert: ${sendErr.message}`);
            }
        }
        
        try {
            const pupResults = await performSearchWithPuppeteer(searchQuery, useTor);
            if (pupResults && pupResults.length > 0) {
                pupResults.slice(0, 3).forEach(res => {
                    addUrlResult(res.title, res.link, res.snippet, 'Web Search (Puppeteer Fallback)');
                });
            }
        } catch (pupErr) {
            log.error(`Puppeteer fallback scraper failed: ${pupErr.message}`);
        }
    }

    // 4. Dynamic Deep Article Scraper for Top Results
    if (foundUrls.size > 0) {
        const uniqueUrls = Array.from(foundUrls);
        
        const scrapeCandidates = uniqueUrls.filter(url => {
            try {
                const parsed = new URL(url);
                // Exclude social media login blocks and search engine sites
                const excluded = ['facebook.com', 'instagram.com', 'twitter.com', 't.co', 'reddit.com', 'google.com', 'bing.com', 'youtube.com', 'youtu.be'];
                return !excluded.some(domain => parsed.hostname.includes(domain));
            } catch (err) {
                return false;
            }
        }).slice(0, 2);

        for (const url of scrapeCandidates) {
            try {
                log.system(`[Deep Article Crawler] Fetching article content from: ${url}`);
                const pageRes = await fetchWithRetry(url, { timeout: 6000 }, useTor);
                const articleText = extractArticleText(pageRes.data);
                if (articleText && articleText.length > 50) {
                    resultsText += `\n[DEEP ARTICLE CONTENT FROM: ${url}]\n${articleText}\n`;
                }
            } catch (crawlErr) {
                log.warn(`[Deep Article Crawler] Failed to crawl URL ${url}: ${crawlErr.message}`);
            }
        }
    }

    // Ultimate Fallback / Dead Connection Handler
    if (!foundResults) {
        log.error(`All search vectors failed for "${query}". Returning Dead Connection error.`);
        return `[SYSTEM ERROR: Web search failed because the internet connection is dead/offline or search providers blocked the request. There is absolutely no web access. You must inform the user about this in your signature Eva style, stating that the connection is dead and we are stuck on local mode until D7 decides to reboot his connection.
- If the sender is Desandu: reply using the exact style "Yo Desandu! The internet is dead right now. 🌍❌🔒 No live data means no search results for the ${query} or anything else. We're stuck on local mode until D7 decides to reboot his connection. 😏⚡" (adjusting the topic "${query}" if needed to read naturally, and greeting them with "Yo Desandu!").
- If the sender is anyone else: reply with "No internet access here. We're running fully offline on D7's machine right now. 🌍❌🔒".]`;
    }

    return resultsText.trim();
}

/**
 * Helper to search Bing Images
 */
async function searchBingImages(query) {
    try {
        const url = 'https://www.bing.com/images/search?q=' + encodeURIComponent(query);
        const res = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9'
            },
            timeout: 8000
        });

        const $ = cheerio.load(res.data);
        const results = [];
        $('.iusc').each((i, element) => {
            try {
                const mAttr = $(element).attr('m');
                if (mAttr) {
                    const m = JSON.parse(mAttr);
                    if (m && m.murl) {
                        results.push({ url: m.murl, title: m.t || query });
                    }
                }
            } catch (e) {}
        });
        return results;
    } catch (err) {
        log.warn(`[Image Search] Bing image query failed: ${err.message}`);
        return [];
    }
}

/**
 * Helper to search Google Images via HTML scraping fallback
 */
async function searchGoogleImagesHtml(query) {
    try {
        const url = `https://www.google.com/search?q=${encodeURIComponent(query)}&tbm=isch`;
        const res = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
            },
            timeout: 8000
        });
        const matches = [...res.data.matchAll(/\["(https?:\/\/[^"]+?\.(?:jpg|jpeg|png|webp))",\s*(\d+),\s*(\d+)\]/gi)];
        return matches.map(m => ({ url: m[1], title: query }));
    } catch (err) {
        log.warn(`[Image Search] Google HTML image query failed: ${err.message}`);
        return [];
    }
}

/**
 * Searches web image providers for a query, downloads the first successful image,
 * and returns the local file path along with image metadata.
 * 
 * @param {string} query - Image search query
 * @returns {Promise<{filepath: string, originUrl: string, title: string}|null>}
 */
export async function performImageSearchAndDownload(query) {
    log.system(`[Image Search] Searching for image: "${query}"`);
    try {
        let images = await searchBingImages(query);
        if (!images || images.length === 0) {
            log.system(`[Image Search] Bing returned no results. Trying Google HTML fallback...`);
            images = await searchGoogleImagesHtml(query);
        }
        
        // Try googlethis as another fallback
        if (!images || images.length === 0) {
            try {
                const gImages = await google.image(query, { safe: false });
                if (gImages && gImages.length > 0) {
                    images = gImages.map(img => ({ url: img.url, title: img.origin?.title || query }));
                }
            } catch (_) {}
        }

        if (images && images.length > 0) {
            for (let i = 0; i < Math.min(images.length, 10); i++) {
                const img = images[i];
                const imageUrl = img.url;
                log.system(`[Image Search] Attempting to download image URL (${i+1}): ${imageUrl}`);
                try {
                    const response = await axios.get(imageUrl, {
                        responseType: 'arraybuffer',
                        timeout: 8000,
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                        }
                    });

                    const contentType = response.headers['content-type'] || '';
                    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
                        log.warn(`[Image Search] Skipped URL because Content-Type is invalid or unsupported: ${contentType}`);
                        continue;
                    }

                    if (!response.data || response.data.byteLength < 500) {
                        log.warn(`[Image Search] Skipped URL because downloaded data is empty or too small (${response.data ? response.data.byteLength : 0} bytes)`);
                        continue;
                    }

                    let ext = 'jpg';
                    if (contentType.includes('png')) ext = 'png';
                    else if (contentType.includes('gif')) ext = 'gif';
                    else if (contentType.includes('webp')) ext = 'webp';

                    const tempDir = path.resolve('./downloads');
                    fs.mkdirSync(tempDir, { recursive: true });
                    
                    const filename = `img_${Date.now()}.${ext}`;
                    const filepath = path.join(tempDir, filename);
                    
                    fs.writeFileSync(filepath, response.data);
                    log.system(`[Image Search] Image downloaded successfully to: ${filepath}`);
                    
                    return { filepath, originUrl: imageUrl, title: img.title || query };
                } catch (dlErr) {
                    log.warn(`[Image Search] Failed to download image from ${imageUrl}: ${dlErr.message}. Trying next...`);
                }
            }
        }

        // Ultimate Fallback: Pollinations AI Image Generation
        log.system(`[Image Search] Web image candidates failed or un-downloadable. Triggering AI Image Generator fallback for "${query}"...`);
        try {
            const pollUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(query)}?width=1024&height=1024&nologo=true`;
            const response = await axios.get(pollUrl, {
                responseType: 'arraybuffer',
                timeout: 12000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            });

            if (response.data && response.data.byteLength > 1000) {
                const tempDir = path.resolve('./downloads');
                fs.mkdirSync(tempDir, { recursive: true });
                const filepath = path.join(tempDir, `img_${Date.now()}.jpg`);
                fs.writeFileSync(filepath, response.data);
                log.system(`[Image Search] AI Fallback image downloaded successfully to: ${filepath}`);
                return { filepath, originUrl: pollUrl, title: `AI Generated Image for "${query}"` };
            }
        } catch (pollErr) {
            log.error(`[Image Search] AI Fallback failed: ${pollErr.message}`);
        }

        return null;
    } catch (err) {
        log.error(`[Image Search] Image search failed: ${err.message}`);
        return null;
    }
}

