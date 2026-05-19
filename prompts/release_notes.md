*🚀 DΞV7-V3 OFFICIAL RELEASE NOTES*
_Version 3.0.0 (Current) — Powered by Baileys + LM Studio + Central Orchestrator_

━━━━━━━━━━━━━━━━━━

*🔥 MAJOR SYSTEM UPGRADES*

*• Agentic Web Search & Tool Routing*
DΞV7 is now driven by a centralized intent analyzer and autonomous tools. Hardcoded web-search has been completely removed in favor of Agentic Context-Aware Search—the LLM reads the full conversation history and decides on its own exactly what search query to execute (e.g. converting "search about this more" into an exact contextual query) for perfect accuracy.

*• Dual-Stage Memory System*
- *Short-Term Rolling Buffer:* A 5-message rolling history per chat. Trigger terms are automatically stripped to prevent self-referential generation loops.
- *Agentic Long-Term Memory:* Fully autonomous retrieval-based system. The LLM intercepts important facts dynamically and securely saves them to long-term memory behind the scenes. Manual saves (`remember this: [fact]`) are also supported. Recalls and injects relevant memories dynamically based on semantic overlap.
- *Context Summarizer:* Asynchronously summarizes older parts of the conversation in the background to preserve memory without bloating the context window.

*• Thinking & Process Locking*
Per-chat lock mechanism locks processing during reasoning and web search. Overlapping generation cycles are prevented, and new incoming triggers from other users are dropped while the lock is active.

*• Quoted Reply Threading*
Replies are now sent as WhatsApp quoted responses, threading directly back to the triggering message. This increases readability in group chats and busy threads.

*• Advanced diagnostics & Observability*
The `/diag7` command has been expanded to provide real-time updates on process memory, queue state, last response latency, estimated token sizes, and web search logs.

*• Upgraded Disrespect & Roast Engine*
Roast triggers and style rules have been heavily optimized to detect and counter offensive jokes, specific product rivalries (such as Apple/Android ecosystem teasing), and general insults with cinematic sarcasm and sharp counter-roasts.

━━━━━━━━━━━━━━━━━━

*💬 DΞV7 INTERACTIVE COMMANDS*

*📢 Public Commands (Accessible to Anyone):*
• `/updates7` — Displays these beautiful, formatted release notes to keep everyone in the loop!
• `/contact7 <message>` — Forward a priority message directly to D7's personal alerts!
• `/mode7 [professional|philosopher|reset]` — Switches bot operational mode for the active chat. (Note: `nsfw` mode remains exclusive to VIP Mods & Creator).

*👑 VIP & QA Commands (For D7 and Whitelisted VIP QA Moderators):*
_Note: VIP Mods can only run these in Direct Messages._
• `/clear7` — Wipes short-term buffer, long-term memory, and summaries for the active chat/group.
• `/diag7` — Displays real-time diagnostic indicators (RAM usage, queue status, latency, active locks).
• `/qa7 <memory|search|reasoning|lock|latency>` — Runs structured diagnostics tests to verify runtime health.
• `/mode7 nsfw` — Switches bot to NSFW mode (exclusive to VIP mods and D7).
• `/pause7 <minutes>` — Temporarily pauses AI auto-replies.
• `/mem7 on` / `/mem7 off` — Toggles the temporary message buffer on or off.
• `/rawsearch7 <query>` — Bypasses the AI and dumps raw Google scraping logs.
• `/vip7 <on|off>` — Toggles your active VIP status for normal user simulation.

*🔒 Creator Commands (Strictly Owner Only):*
• `/logs7 <activity|error|memory|lock>` — Extracts the last 25 lines of system logs directly to WhatsApp.

━━━━━━━━━━━━━━━━━━

*⚡ PREVIOUS FEATURES INHERITED*
• *Multilingual Singlish & English*
• *Mention-Only Activation*
• *Roast Layer & Sarcastic Tone*

━━━━━━━━━━━━━━━━━━

_"Quiet in the shadows, absolute in execution. Forever loyal to D7!!"_