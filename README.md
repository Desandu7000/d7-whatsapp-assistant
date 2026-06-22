# Event-Driven WhatsApp AI Assistant

A production-grade, event-driven WhatsApp AI assistant built using the **Baileys** library, **LM Studio** (for local LLM inference), and an optimized **Dual-Stage Memory System**. 

The assistant is designed to run locally on consumer hardware, offering high-fidelity persona styling, robust real-time web scraping, sequential message queues to prevent rate limiting, and an intelligent intent router.

---

## 🚀 Key Features

### 1. Central Orchestrator & Tool Routing
Every incoming message is parsed by an orchestrator to determine intent:
* **`CHAT`**: Standard conversational flow. Triggered by mentioning configured trigger words (e.g. *'Eva'*, *'evaa'*) or directly replying/quoting any of the bot's previous messages (prefixed with `[Eva-`).
* **`SEARCH`**: Triggers DuckDuckGo scrapers to gather real-time data.
* **`DIAGNOSTICS` / `QA_TEST`**: Evaluates system latency, memory allocation, and concurrency lock states.
* **`SAVE_MEMORY` / `FORGET_MEMORY`**: Records and deletes user facts (e.g. *"remember my name is John"*).

### 2. Optimized Dual-Stage Memory System
* **Short-Term Memory**: A rolling context buffer per chat. Triggers and self-references are automatically stripped to avoid generation loops. The buffer length is governed by the `MESSAGE_BUFFER_SIZE` configuration.
* **Long-Term Memory**: A JSON-based fact database. When a user asks the assistant to remember something, it is saved. Relevant facts are dynamically recalled and injected when query words overlap.
* **Low I/O Latency Caching**: Resolved JID memory files are cached in-memory using a path lookup map (`pathCache`), avoiding synchronous, blocking directory reads on every incoming message.
* **Static Token Filter**: Stop-word filtering lists are pre-allocated statically to optimize CPU overhead during memory searches.

### 3. Semantic Emotional Media Engine
Replaces static bot avatars with a dynamic, context-aware GIF engine:
* **Zero-Latency Heuristics**: Analyzes the emotional tone of incoming messages instantly (e.g., sadness, anger, respect, flirty) and rolls a probability check to send an emotionally matching GIF natively with the response.
* **Anti-Spam & Cooldowns**: Automatically tracks chat velocity and applies strict per-chat cooldowns (30–60 seconds) to prevent GIF flooding.
* **Thinking State Visuals**: Sends a 'Thinking' GIF natively to lock the conversation context during heavy operations like Web Search.

### 4. Multimodal Native Vision Integration
* For image messages, the assistant downloads the media buffer directly, encodes it to base64, and sends it to LM Studio's OpenAI-compatible Vision API format (`image_url` block).
* This replaces slow, resource-heavy WebAssembly OCR engines, allowing local multimodal models (e.g., Llama-3.2-Vision, Qwen2-VL) to analyze screenshots, photos, and memes natively.

### 5. Non-Blocking Real-Time Typing Presence
Instead of using fixed delays, the assistant sends a WhatsApp `composing` (typing) status in the background during the LLM generation phase and turns it to `paused` once the message is sent. This removes artificial lag while keeping interactions lifelike.

### 6. Ultimate Web Search & Deep Article Scraper
* **Search Engine Aggregator:** Integrates DuckDuckGo HTML Search and Wikipedia API natively.
* **Crawler User-Agent Rotation:** Randomly rotates request headers using official search engine bots (`Googlebot`, `Bingbot`, `Yahoo! Slurp`, and `DuckDuckBot`) to bypass anti-bot blocks.
* **Tor Proxy Retry Fallback:** Implements a robust `fetchWithRetry` request loop. If a request is blocked or fails on standard routing, it automatically retries via the Tor SOCKS5 proxy.
* **Deep Article Crawler:** Dynamically parses top web search result links (e.g. Hiru News, Daily Mirror, Wikipedia, Quora) and uses content extraction heuristics to pull clean article paragraphs directly into the prompt context.

### 7. Bidirectional Contact Alert Replies
* When a user sends an alert using `/contact <msg>`, the bot delivers it to the owner's private chat.
* The owner can simply quote and reply to the alert message in their own DM. The bot will automatically route and forward the reply back to the original sender's chat, quoting their original message. This allows the creator to manage alert responses without ever leaving their personal DM with the bot.

---

## 🛠️ Tech Stack
* **Runtime**: Node.js (ES Modules)
* **WhatsApp Linkage**: `@whiskeysockets/baileys`
* **Inference Server**: LM Studio (OpenAI-compatible `/v1/chat/completions` endpoint)
* **HTML Parsing/Scraping**: `cheerio` + `axios`
* **Local DB**: File-based JSON buffers

---

## 📁 Repository Structure
```text
d7-whatsapp-assistant/
├── config/
│   └── settings.js            # Bot settings (JIDs, temperature, endpoints)
├── logics/
│   ├── chatLogger.js          # Persistent log manager for chat history
│   ├── jid_name_cache.js      # JID/LID/Name mappings and cache synchronizer
│   ├── llm.js                 # LLM request assembler & Vision formatter
│   ├── logger.js              # Multi-channel color-coded console/file logger
│   ├── orchestrator.js        # Central intent analyzer & tool executor
│   ├── search.js              # DuckDuckGo scraper
│   └── whatsapp.js            # Baileys client wrapper
├── memory/
│   ├── long_term/             # Saved long-term facts JSONs per JID
│   ├── summaries/             # Summarized conversation logs per JID
│   └── memory.js              # Dual-stage memory CRUD interface
├── prompts/
│   ├── Eva_Brown.txt          # Active system prompt profile
│   ├── help_guide.md          # User manual (/help)
│   └── release_notes.md       # Public updates notes (/updates)
├── logs/                      # Log files and active chats markdown logs
├── main.js                    # Bootstrapper and command processor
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
* **`OWNER_JID`**: Your primary WhatsApp ID (e.g., `94777978731@s.whatsapp.net`).
* **`MODERATOR_JIDS`**: Whitelisted users who can run VIP commands.
* **`LM_STUDIO_URL`**: Your local completions endpoint (defaults to `http://127.0.0.1:1234/v1/chat/completions`).

### 3. Load the Model in LM Studio
For best results, use **`Qwen-2.5-Coder-7B-Instruct`** or a Vision-capable model (like **`Llama-3.2-Vision`**):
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

### 5. Process Management
Save the process list so they automatically reboot with Windows:
```bash
pm2 save
```

To control the assistant process:
* `pm2 stop eva-assistant`
* `pm2 start eva-assistant`
* `pm2 restart eva-assistant`

---

## 💬 Command Reference

### Public Commands (Works Everywhere, for Everyone)
* `/help` — Summons the user manual and help guide.
* `/updates` — Prints the latest version release notes to the chat.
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
* `/gifdebug [on|off]` — Disables GIF cooldowns and forces 100% trigger rate in the **current chat**.

### Owner Commands (Strictly Creator Only)
* `/logs [activity|error|memory|lock]` — Dumps recent lines from system logs.
* `/logs chats` — Lists all saved chat history logs.
* `/logs <chatId>` — Extracts and sends the full chat history of a specific conversation as a text file.

---

## 📝 License
Proprietary / Closed Source. Maintained exclusively by Desandu (D7).
