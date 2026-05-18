*🚀 DΞV7-V2 OFFICIAL RELEASE NOTES*
_Version 2.0.0 (Current) — Powered by Baileys + LM Studio_

━━━━━━━━━━━━━━━━━━

*🔥 MAJOR SYSTEM UPGRADES*

*• Node.js & Baileys Architecture*
Fully migrated away from heavy browser automation (Playwright/Selenium) to a direct, event-driven socket connection. Zero browser overhead, ultra-low RAM usage, and instant message ingestion.

*• LM Studio Local LLM Engine*
Swapped out Ollama for LM Studio integration, allowing high-performance execution of model *qwen3.5-4b-uncensored*.

*• Context & Token Optimization*
Removed heavy prompt loading overhead from the API payload. The system prompt is now managed directly inside LM Studio, preventing context overflows (400 Bad Request errors) and unlocking lightning-fast response times.

*• Owner Intercept System*
If anyone mentions *D7*, *Desandu*, *Dessa*, *Desa*, or *Desabandu*, DΞV7 immediately intercepts to state that the owner is currently busy. No LLM response lag, instant auto-replies!

*• Rolling Buffer & Anti-Loop*
Implemented a rolling memory buffer to feed accurate conversation context to the AI, coupled with refined anti-loop protections to allow logging of owner manual commands without infinite self-replying.

*• Ghost Mode (No Blue Ticks!)*
DΞV7 reads and replies instantly, but intentionally leaves read receipts off. If you see grey ticks even after a reply, D7 isn't ignoring you, his ghost assistant is just holding the fort!

━━━━━━━━━━━━━━━━━━

*💬 DΞV7 INTERACTIVE COMMANDS*

*📢 Public Commands (Accessible to Anyone):*
• `/updates7` — Displays these beautiful, formatted release notes to keep everyone in the loop!

*👑 Owner-Only Commands (Authorized for D7 Only):*
• `/pause7 <minutes>` — Temporarily pauses the bot's AI auto-replies (e.g., `/pause7 10` for a 10-minute pause) so the owner can take over manually.
• `/clear7` — Completely wipes the stored AI memory context for the active chat session.
• `/memory7` — Inspects the last 1000 characters of persistent filesystem memory stored for the current chat.

━━━━━━━━━━━━━━━━━━

*⚡ PREVIOUS MAJOR FEATURES INHERITED*
• *Multilingual Comprehension:* Excellent understanding of Singlish inputs, replying naturally in English.
• *Mention-Only Activation:* Keeps quiet in group chats unless triggered.
• *Roast Layer:* Sarcastic, funny, and fiercely loyal to D7.

━━━━━━━━━━━━━━━━━━

_DΞV7 is no longer just a bot... It’s becoming infrastructure!_

_"Quiet in the shadows, absolute in execution. Forever loyal to D7!!"_