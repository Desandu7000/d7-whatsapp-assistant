# DΞV7-V4.2 — Advanced WhatsApp AI Assistant

**DΞV7-V4.2** is a production-grade, event-driven WhatsApp AI assistant built using the **Baileys** library, **LM Studio** (for local LLM inference), and a custom **Dual-Stage Memory System**. 

The bot is designed to run locally on consumer hardware, offering high-fidelity persona styling, robust real-time web scraping, sequential message queues to prevent rate limiting, and an intelligent intent router.

---

## 🚀 Key Features

### 1. Central Orchestrator & Tool Routing
Instead of sending requests blindly, every incoming message is parsed by an orchestrator to determine intent:
* **`CHAT`**: Standard conversational flow.
* **`SEARCH`**: Triggers duckduckgo scrapers to gather real-time data.
* **`QA` / `DIAGNOSTIC`**: Evaluates system latency, memory allocation, and lock states.
* **`MEMORY_SAVE`**: Permanently records user facts (e.g. *"remember my name is Desandu"*).

### 2. Dual-Stage Memory System
* **Short-Term Memory**: A rolling 5-message context buffer per chat. Triggers and name self-references are automatically stripped to avoid generation loops.
* **Long-Term Memory**: A JSON-based fact database. When a user asks to remember something, it is saved. Relevant facts are dynamically recalled and injected when query words overlap.
* **Background Summarizer**: Older messages in the rolling buffer are summarized asynchronously to keep the LLM context lightweight and fast.

### 3. Persona Modes
DΞV7-V4.2 supports 4 separate, isolated chat modes configured per conversation:
* **Default Mode**: Sassy, dry, humorous, and fast.
* **Professional Mode**: Formal, expert consultant tone, with zero roast/sarcasm and always-on web search logic.
* **Philosopher Mode**: Introspective, Socratic, using grand Shakespearean metaphors, deep emotional resonance, and literary quotes.
* **NSFW Mode (VIP Only)**: Uncensored, suggestive, and highly flirtatious tone with no safety limitations.

### 4. Semantic Emotional Media Engine
Replaces traditional static bot avatars with a dynamic, context-aware GIF engine:
* **Zero-Latency Heuristics**: Analyzes the emotional tone of incoming messages instantly (e.g., sadness, anger, respect) and rolls a probability check to send an emotionally matching GIF natively with the response.
* **Anti-Spam & Cooldowns**: Automatically tracks chat velocity and applies strict per-chat cooldowns (15-30 minutes) to prevent GIF flooding in group chats.
* **Thinking State Visuals**: Sends a 'Thinking' GIF natively to lock the conversation context during heavy operations like Web Search or OCR Document Analysis.

### 5. Non-Blocking Real-Time Typing Presence
Instead of using fixed delays, the bot sends a WhatsApp `composing` (typing) status in the background during the LLM generation phase and turns it to `paused` once the message is sent. This removes artificial lag while keeping the bot looking incredibly lifelike.

### 6. Robust Google/DuckDuckGo Scraper
Scrapes live web search snippets and links dynamically, sending progress updates to the user (e.g. *Digging through the web...*) and strictly forcing the LLM to cite URLs.

---

## 🛠️ Tech Stack
* **Runtime**: Node.js (ES Modules)
* **WhatsApp Linkage**: `@whiskeysockets/baileys`
* **Inference Server**: LM Studio (OpenAI-compatible `/v1/chat/completions`)
* **HTML Parsing/Scraping**: `cheerio` + `axios`
* **Local DB**: File-based JSON buffers

---

## 📁 Repository Structure
```text
d7-whatsapp-assistant/
├── config/
│   └── settings.js            # Bot settings (JIDs, temperature, endpoints)
├── logics/
│   ├── llm.js                 # LLM request assembler & token manager
│   ├── logger.js              # Multi-channel color-coded console/file logger
│   ├── orchestrator.js        # Central intent analyzer & tool executor
│   ├── search.js              # DuckDuckGo scraper
│   └── whatsapp.js            # Baileys client wrapper
├── memory/
│   ├── long_term/             # Saved long-term facts JSONs per JID
│   ├── summaries/             # Summarized conversation logs per JID
│   └── memory.js              # Dual-stage memory CRUD interface
├── prompts/
│   ├── core/                  # Base identity and behavior constraints
│   ├── modes/                 # Mode specific text prompts
│   └── release_notes.md       # Publicly viewable updates notes (/updates7)
├── logs/                      # Log files (activity.log, error.log, etc.)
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
Open `config/settings.js` and update your primary WhatsApp configurations:
* **`OWNER_JID`**: Your primary WhatsApp ID (e.g., `94777978731@s.whatsapp.net`).
* **`MODERATOR_JIDS`**: Whitelisted users who can run VIP commands in DMs.
* **`LM_STUDIO_URL`**: Your local completions endpoint (defaults to `http://127.0.0.1:1234/v1/chat/completions`).

### 3. Load the Model in LM Studio
For best results, use **`DeepSeek-R1-Distill-Llama-8B`** or **`Qwen-2.5-Coder-7B-Instruct`**:
1. Load your model in LM Studio.
2. Set the **Context Length** to **`16384`** (or `8192`).
3. Select the **`ChatML`** prompt preset.
4. Drag the **GPU Offload** slider to **`Max`** (100% offload).
5. Start the local server.

### 4. Boot All Services (Tor, Main Bot) under PM2
You can start both services simultaneously using the PM2 ecosystem configuration:
```bash
pm2 start ecosystem.config.cjs
```
This registers the processes in PM2:
* **`dev7-v4`** (the main WhatsApp bot)
* **`tor-proxy`** (the secure search privacy network)

### 5. Process Persistence & Management
Save the process list so they automatically reboot with Windows:
```bash
pm2 save
```

If you want to start, stop, or restart **only** the main bot (without affecting Tor):
* `pm2 stop dev7-v4`
* `pm2 start dev7-v4`
* `pm2 restart dev7-v4`

---

## 💬 Command Reference

### Public Commands (Works Everywhere, for Everyone)
* `/help7` — Summons the user manual and help guide.
* `/updates7` — Prints the latest version release notes to the chat.
* `/vip7` — Audits your current VIP/Moderator clearance status.
* `/contact7 <msg>` — Dispatches an urgent alert directly to the Owner's device.
* `/mode7 [professional|philosopher|reset]` — Changes the active personality mode for the **current chat** only.

### VIP/Moderator Commands
> All VIP commands work in **both DMs and Group Chats**. Effects are always scoped to the chat where the command was run.

* `/mode7 nsfw` — Switches chat mode to NSFW for this chat (exclusive to VIPs & Owner).
* `/vip7 [on|off]` — Simulates normal user privileges for testing.
* `/pause7 <mins>` — Hibernates AI generation in the **current chat** for a set duration.
* `/mem7 [on|off]` — Toggles short-term memory tracking in the **current chat**.
* `/clear7` — Wipes short-term, long-term, and summarized memory files for this chat.
* `/checkmem7` — Views short-term, summary, and long-term memories for this chat.
* `/diag7` — Displays real-time diagnostic indicators (RAM usage, queue status, latency, active locks).
* `/rawsearch7 <query>` — Runs a raw search request, bypassing the LLM.
* `/gifdebug7 [on|off]` — Disables GIF cooldowns and forces 100% trigger rate in the **current chat**.

### Owner Commands (Strictly Creator Only)
* `/logs7 [activity|error|memory|lock]` — Dumps recent lines from system logs.
* `/logs7 chats` — Lists all saved chat history logs.
* `/logs7 <chatId>` — Extracts and sends the full chat history of a specific conversation as a text file.

---

## 📅 Changelog

### v4.2
* **Context & Token Optimization:** Added dynamic filtering of the contact name cache inside LLM prompts to prevent context bloat and empty replies, saving hundreds of tokens on every message.
* **Emotion & Mode GIFs:** Added `flirty` emotion. Lowered cooldowns (30s-60s). Greetings trigger GIFs 100% of the time. Natively sends GIFs during `/mode7` transitions.
* **Name Resolution:** Replaced ugly JIDs with actual names for user mentions and quoted replies.
* **OCR Upgrades:** Can now run OCR on quoted media (images/PDFs) and strictly avoids hallucinating when there's no text.
* **Memory & Stability:** Fixed message duplication in rolling buffer. Optimized Long-Term Memory to filter stop-words and rank facts.
* **Anti-Spam:** Muted startup connection spam.
* **Personality Tuning:** Enhanced loyalty to Desandu, firmly heterosexual identity, and aggressive roast defense.

---

## 📝 License
Proprietary / Closed Source. Maintained exclusively by Desandu (D7).
