# Eva Assistant v1.0.0-pre2 Release Notes

This release introduces critical enhancements to contextual processing, search reliability, anti-blocking measures, and the emotion heuristic engine.

## Changelog

### 🧠 Context & Memory Engine
*   **Dynamic Gender Context Injection**: Integrated NLP semantic parsing to scan long-term memory records for gender declarations (e.g., "gender is male"). When detected, the prompt builder applies gender-specific styling rules to the user context instructions instead of defaulting to a female persona.

### 🔎 Search & Scraping Infrastructure
*   **Multi-Source Search Aggregator**: Replaced single-source search vectors with a multi-layered fallback search pipeline:
    *   Primary: DuckDuckGo HTML scraping with crawler user-agent rotation.
    *   API-driven: Wikipedia API query resolver.
    *   Developer Q&A: StackOverflow cheerio scraper.
    *   Fact Base: DuckDuckGo Instant Answer API.
*   **Tor Proxy Fallback Routing**: Integrated `socks-proxy-agent` to automatically reroute blocked search queries through a local Tor SOCKS5 proxy on connection failures (403/Forbidden, 202/Challenge).
*   **Dynamic Deep Crawler**: Resolves and crawls the text bodies of top search URLs directly to gather raw data context before feeding the final prompt into the LLM.

### 🤖 Headless CAPTCHA Solver
*   **Puppeteer Fallback Driver**: Integrated a headless Puppeteer browser instance that spawns as a last-resort solver if standard HTTP requests are hit with CAPTCHAs, with real-time status updates broadcast to the chat.

### 🎭 Refined Emotion Engine
*   **Media Cache Refactoring**: Optimized disk I/O by caching available media files in memory on boot.
*   **Emotion Category Consolidation**:
    *   Consolidated the flirty and lovely folders.
    *   Replaced raw anger folder with a sassy/attitude reaction set.
    *   Added a shocked reaction class for high-variance inputs.
*   **Uniform Directories**: Set emotion media roots strictly inside `./images/Eva Brown/`.
