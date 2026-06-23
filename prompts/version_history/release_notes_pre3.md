# Eva Assistant v1.0.0-pre3 Release Notes

This release introduces direct web image search, dynamic visual reference aggregation for web searches, customizable mention rate limits (cooldowns), and media analysis loop protection.

## Changelog

### 🤫 Owner Mentions Rate Limiter (Cooldown)
*   **Customizable Cooldown**: Introduced the `OWNER_MENTION_COOLDOWN` setting (in seconds, default 180 seconds). The auto-reply system now tracks last-sent timestamps per chat and bypasses the *"D7 is busy or away"* notification interceptor if a mention is made within the cooldown window.

### 📷 Direct & Dynamic Image Search Engine
*   **Direct Image Intent**: Configured regex pattern matching (`isImageRequest`) in the intent analyzer to bypass standard bot mention constraints when a user requests an image (e.g., *"send an image of..."*).
*   **Google Image Crawler**: Integrated `googlethis.image` to crawl Google Images, downloading search targets dynamically to the `./downloads/` temporary folder with automated fallbacks (tries the next image in the list if the primary URL fails or times out).
*   **Dynamic Visual Search Reference**: Rerouted standard web search triggers (`[SEARCH: query]`) to run a Google Image search in parallel, downloading and sending a visual reference photo alongside the parsed text results.
*   **Auto-Emotion Bypass**: Appends `[NO_EMOTION]` internal flag to responses when sending a web image. The message parser strips this tag and bypasses emotion GIF evaluations to avoid double-image uploads.

### 🛡️ Media Analysis Loop Protection (Bugfix)
*   **Self-Scrape Prevention**: Fixed a bug where quoting the bot's messages containing emotion images/GIFs caused the vision engine to download and perform OCR/vision analysis on its own outputs. Added a validation rule checking if `cleanQuotedJid` equals `cleanBotJid` to discard quoted media.
