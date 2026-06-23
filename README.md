# Event-Driven WhatsApp AI Assistant (v1.0.0-pre3)

A production-grade, event-driven WhatsApp AI assistant built using the **Baileys** library, **LM Studio** (for local LLM inference), and an optimized **Dual-Stage Memory System**. 

The assistant is designed to run locally on consumer hardware, offering high-fidelity persona styling, robust real-time web scraping, sequential message queues to prevent rate limiting, and an intelligent intent router.

---

## 🚀 Key Features

### 1. Central Intent Router & Tool Routing
Every incoming message is parsed by an orchestrator to determine intent:
* **`CHAT`**: Standard conversational flow. Triggered by mentioning configured trigger words (e.g. *'Eva'*, *'evaa'*) or directly replying/quoting any of the bot's previous messages (prefixed with `[Eva-`).
* **`IMAGE_REQUEST`**: Automatically triggers when users ask for images (e.g., *"Eva, send an image of a red rose"*). Searches the web, downloads the image, and sends it directly with the AI text response merged as the caption.
* **`SEARCH`**: Triggers DuckDuckGo scrapers to gather real-time data.
* **`DIAGNOSTICS` / `QA_TEST`**: Evaluates system latency, memory allocation, and concurrency lock states.
* **`SAVE_MEMORY` / `FORGET_MEMORY`**: Records and deletes user facts (e.g. *"remember my name is John"*).

### 2. Optimized Dual-Stage Memory System
* **Short-Term Memory**: A rolling context buffer per chat. Triggers and self-references are automatically stripped to avoid generation loops. The buffer length is governed by the `MESSAGE_BUFFER_SIZE` configuration.
* **Long-Term Memory**: A JSON-based fact database. When a user asks the assistant to remember something, it is saved. Relevant facts are dynamically recalled and injected when query words overlap.
* **Low I/O Latency Caching**: Resolved JID memory files are cached in-memory using a path lookup map, avoiding synchronous, blocking directory reads on every incoming message.

### 3. Dynamic Image Search & Unified Captions
* **Google Image Crawler**: Integrates `googlethis.image` to crawl web images with fallback error-handling and content-type/file-size validation.
* **Unified Image Captions**: Merges the LLM's text response and search details (title and origin URL) directly as the caption of the sent image instead of sending them as two separate messages, reducing chat noise.
* **Parallel Visual Reference**: Web searches (`[SEARCH: query]`) run a Google Image search in parallel, downloading and sending a visual reference photo with the search results text directly merged as the caption.
* **Pipeline Silencing**: Emits a `[SILENT]` flag from the orchestrator upon sending an image with a caption, instructing the main message processor to halt the flow, bypassing duplicate text sends and suppressing emotion GIF reactions.

### 4. Smart Cooldowns & Protections
* **🤫 Owner Mentions Rate Limiter**: Added a customizable cooldown (`OWNER_MENTION_COOLDOWN` in settings, default 180 seconds) on the automatic "D7 is busy/away" mention response to prevent spamming chats.
* **🛡️ Media Analysis Loop Protection**: Fixed a bug where quoting the bot's own emotion images/GIFs caused the vision engine to download and perform OCR/vision analysis recursively. Discards media if `cleanQuotedJid === cleanBotJid`.
* **Anti-Spam & Cooldowns**: Automatically tracks chat velocity and applies strict per-chat cooldowns to prevent GIF flooding.

### 5. Multimodal Native Vision Integration
* For image messages, the assistant downloads the media buffer directly, encodes it to base64, and sends it to LM Studio's OpenAI-compatible Vision API format (`image_url` block).
* Allows local multimodal models (e.g., Llama-3.2-Vision, Qwen2-VL) to analyze screenshots, photos, and memes natively.

### 6. Non-Blocking Real-Time Typing Presence
Instead of using fixed delays, the assistant sends a WhatsApp `composing` (typing) status in the background during the LLM generation phase and turns it to `paused` once the message is sent. This removes artificial lag while keeping interactions lifelike.

### 7. Bidirectional Contact Alert Replies
* When a user sends an alert using `/contact <msg>`, the bot delivers it to the owner's private chat.
* The owner can simply quote and reply to the alert message in their own DM. The bot will automatically route and forward the reply back to the original sender's chat, quoting their original message.

---

## 🛠️ Tech Stack
* **Runtime**: Node.js (ES Modules)
* **WhatsApp Linkage**: `@whiskeysockets/baileys`
* **Inference Server**: LM Studio (OpenAI-compatible `/v1/chat/completions` endpoint)
* **HTML/Image Scraping**: `cheerio` + `axios` + `googlethis` + `socks-proxy-agent`
* **Local DB**: File-based JSON buffers

---

## 📁 Repository Structure
```text
d7-whatsapp-assistant/
├── config/
│   └── settings.js            # Bot settings (JIDs, cooldowns, endpoints)
├── logics/
│   ├── chatLogger.js          # Persistent log manager for chat history
│   ├── emotions.js            # Emotion GIF selector heuristics
│   ├── jid_name_cache.js      # JID/LID/Name mappings and cache synchronizer
│   ├── llm.js                 # LLM request assembler & Vision formatter
│   ├── logger.js              # Multi-channel color-coded console/file logger
│   ├── orchestrator.js        # Central intent analyzer & tool executor
│   ├── search.js              # Web and image scraper
│   └── whatsapp.js            # Baileys client wrapper
├── memory/
│   ├── long_term/             # Saved long-term facts JSONs per JID
│   ├── summaries/             # Summarized conversation logs per JID
│   └── memory.js              # Dual-stage memory CRUD interface
├── prompts/
│   ├── help_guide.md          # User manual (/help)
│   ├── info.md                # Bot details & credits (/about)
│   └── version_history/       # Release notes history files
├── logs/                      # Log files and active chats markdown logs
├── main.js                    # Bootstrapper and command processor
├── SECURITY.md                # Vulnerability disclosure policies
├── package.json
└── README.md                  # This file
```

---

## ⚙️ Setup & Installation

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Settings
Open `config/settings.js` and update your primary configurations:
* **`OWNER_JID`**: Your primary WhatsApp ID (e.g., `your-number@s.whatsapp.net`).
* **`LM_STUDIO_URL`**: Your local completions endpoint (defaults to `http://127.0.0.1:1234/v1/chat/completions`).
* **`OWNER_MENTION_COOLDOWN`**: Delay in seconds between "busy/away" mention responses (default: `180`).

### 3. Load the Model in LM Studio
For best results, use a Vision-capable model (like **`Llama-3.2-Vision`**):
1. Load your model in LM Studio.
2. Set the **Context Length** to **`16384`** (or `8192`).
3. Select the **`ChatML`** prompt preset.
4. Drag the **GPU Offload** slider to **`Max`** (100% offload).
5. Start the local server.

### 4. Boot All Services under PM2
You can start both the assistant and secure Tor proxy processes simultaneously:
```bash
pm2 start ecosystem.config.cjs
```
This registers the processes in PM2:
* **`eva-assistant`** (the main WhatsApp assistant process)
* **`tor-proxy`** (the secure search privacy network)

---

## 💬 Command Reference

### Public Commands (Works Everywhere, for Everyone)
* `/help` — Summons the user manual and help guide.
* `/about` — Prints information about the bot and developers.
* `/vip` — Audits your current VIP/Moderator clearance status.
* `/contact <msg>` — Dispatches an urgent alert directly to the Owner's device.

### VIP/Moderator Commands
* `/vip [on|off]` — Simulates normal user privileges for testing.
* `/pause <mins>` — Pauses AI generation in the **current chat** for a set duration.
* `/mem [on|off]` — Toggles short-term memory tracking in the **current chat**.
* `/clear` — Wipes short-term, long-term, and summarized memory files for this chat.
* `/checkmem` — Views short-term and long-term memories for this chat.
* `/diag` — Displays real-time diagnostic indicators (RAM usage, queue status, latency).
* `/rawsearch <query>` — Runs a raw search request, bypassing the LLM.
* `/emodebug [on|off]` — Disables media cooldowns and forces 100% trigger rate in the **current chat**.

### Owner Commands (Strictly Creator Only)
* `/logs [activity|error|memory|lock]` — Dumps recent lines from system logs.
* `/logs chats` — Lists all saved chat history logs.
* `/logs <chatId>` — Extracts and sends the full chat history of a specific conversation as a text file.

---

## 🛡️ Security Policy
Please refer to our [SECURITY.md](SECURITY.md) file to report vulnerabilities securely and privately.

---

## 📝 License
**Proprietary / Closed Source.**

Copyright (c) 2026 **Desandu Hettiarachchi (D7)**. All rights reserved.

Unauthorized copying, modification, distribution, or use of this software is strictly prohibited. See [LICENSE](LICENSE) for full terms.
