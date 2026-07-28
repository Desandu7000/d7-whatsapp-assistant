# Eva Assistant v1.0.0-pre4 Release Notes

This release introduces a robust multi-provider web image search engine, AI fallback image generation, and expanded conversational intent detection for image requests.

## Changelog

### 📷 Multi-Provider Image Search Engine
*   **Bing & Google Fallbacks**: Replaced the deprecated `googlethis` batchexecute RPC scraper with a resilient multi-tier image search architecture. Searches Bing Images directly as the primary engine with a fallback to Google Images HTML scraping.
*   **AI Image Generation Fallback**: Integrated Pollinations AI (`image.pollinations.ai`) as an automatic ultimate fallback. If search engines yield no downloadable images or block requests, Eva automatically generates and delivers a high-quality AI image matching the prompt.
*   **Multi-Format & Network Resiliency**: Automatically filters invalid image types (such as SVGs) and attempts download across up to 10 candidate URLs with custom browser header rotation.

### 🧠 Flexible Image Request Intent Analysis
*   **Conversational Syntax Expansion**: Enhanced `isImageRequest` regex in the intent analyzer to match polite and natural conversational phrasing (e.g., *"send me an image of a cat, or anything else"*, *"can you send me a picture of..."*, *"could you show me photos of..."*, *"send cat pics"*).
*   **Dynamic Query Extraction**: Supports any search subject dynamically without hardcoding or query restriction.
