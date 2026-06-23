# Eva Assistant v1.0.0-pre3 Release Notes

This release introduces direct web image search, dynamic visual reference aggregation for web searches, customizable mention rate limits (cooldowns), and media analysis loop protection.

## Changelog

### 🤫 Owner Mentions Rate Limiter (Cooldown)
*   **Customizable Cooldown**: Introduced the `OWNER_MENTION_COOLDOWN` setting (in seconds, default 180 seconds). The auto-reply system now tracks last-sent timestamps per chat and bypasses the *"D7 is busy or away"* notification interceptor if a mention is made within the cooldown window.

### 📷 Direct & Dynamic Image Search Engine
*   **Direct Image Intent**: Configured regex pattern matching (`isImageRequest`) in the intent analyzer to directly handle image queries when the bot is summoned (e.g., *"Eva, send an image of a rose"*).
*   **Google Image Crawler**: Integrated `googlethis.image` to crawl Google Images, downloading search targets dynamically to the `./downloads/` temporary folder with automated fallbacks (tries the next image in the list if the primary URL fails or times out).
*   **Dynamic Visual Search Reference**: Rerouted standard web search triggers (`[SEARCH: query]`) to run a Google Image search in parallel, downloading and sending a visual reference photo alongside the parsed text results.
*   **Unified Image Captions**: Merges the LLM's text response and search metadata (title, origin URL) directly into the image caption, providing a cleaner, unified message instead of two separate messages.
*   **Pipeline Silencing**: Emits a `[SILENT]` flag from the orchestrator upon sending an image with caption, instructing the main message processor to halt the flow, bypassing any secondary text sends and suppressing emotion GIF reactions for the message.

### 🛡️ Media Analysis Loop Protection (Bugfix)
*   **Self-Scrape Prevention**: Fixed a bug where quoting the bot's messages containing emotion images/GIFs caused the vision engine to download and perform OCR/vision analysis on its own outputs. Added a validation rule checking if `cleanQuotedJid` equals `cleanBotJid` to discard quoted media.
