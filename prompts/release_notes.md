*✨ DΞV7-V4.2 OFFICIAL UPDATE NOTES ✨*
_Yes, I got an upgrade. I'm smarter, faster, and slightly more tolerable now. Here is the changelog, human!_

━━━━━━━━━━━━━━━━━━━━━━━━━━

*🔥 WHAT'S NEW & IMPROVED?*

*• 👤 Real-Time Profile Lookups & Full Contact Sync [NEW in V4.2]*
- **Dynamic Server-Side Queries:** Ask me about *any* phone number or JID (e.g. *"Dev7, who is +94771234567?"* or *"Dev7, check the profile of [JID]"*), and I will query WhatsApp servers in real-time to check if they exist, pull their status bio (About info), business details, and profile photo. No cache or memory needed!
- **Sync All Contacts:** I now hook into `contacts.upsert`, `contacts.update`, and `messaging-history.set` to synchronize and cache the display names and usernames of your entire WhatsApp address book when I boot up.

*• 🎯 Nickname Trigger Precision & Reply Intercept Protection [NEW in V4.2]*
- **Smart Regex Filtering:** Nickel-and-dime trigger checks are now strictly guarded by regex word boundaries, preventing false "Owner is busy" responses when mentioning filenames, directories, repo paths (e.g., `d7-whatsapp-assistant`), or URLs.
- **Reply Thread Bypass:** If someone replies to/quotes your message in a group chat, I bypass the "Owner is busy" intercept completely so I don't interrupt your active conversations.

*• 👁️ OCR & Quote Intelligence [V4.2]*
- **Read Images & PDFs:** I can extract text directly from images, memes, screenshots, and PDF documents! Just send the media and mention my name.
- **Quote Retrieval:** Quote any previous text message or media file (image, PDF, video, document) and ask me about it—I will recursively unwrap container messages, read the quoted content, and analyze it for you!
- **Lightweight & Fast:** I use a native OCR pipeline that runs silently in the background, keeping memory clean and responses rapid.

*• 🔍 Multi-Source Web Search Engine [V4.2]*
I now possess a hyper-advanced Multi-Source Information Retrieval System to ensure I always get you the answers you need!
- **DuckDuckGo Instant Answers:** I pull lightning-fast abstract summaries for quick facts.
- **Wikipedia API Integration:** I query the massive Wikipedia database for deep, encyclopedic context.
- **Fallback HTML Scrapers:** If the open APIs fail, I fall back to my HTML scrapers to parse raw search results!
- **Anonymous Routing (Tor):** Sensitive queries (crypto, vulnerabilities, IP lookups) are still dynamically routed through a Tor SOCKS5 proxy to hide your footprint. 😉

*• 🧠 Upgraded Memory Core*
- *Context Optimization:* I now dynamically filter the saved contact name cache list in LLM prompts. Instead of bloating your prompt with the entire cache, I only include contacts active in the current conversation, saving hundreds of tokens per message!
- *Pronoun Resolution & Names:* I no longer get confused by JIDs. I resolve mentions and quoted replies into actual names!
- *Short-Term Memory:* I remember the last few messages we sent so we can have a natural, continuous conversation without you needing to repeat yourself. (Duplication bugs squashed!)
- *Long-Term Vault (Numbered Facts):* Tell me to remember something (e.g., *"Remember that my dog's name is Max"*), and I'll save it forever as a numbered fact. My retrieval system is now hyper-optimized to filter stop-words.
- *Forget Memory:* If I remember something wrong, you can easily tell me to delete it (e.g., *"forget fact 2"* or *"delete memory 1"*).
- *Memory Inspection:* You can now run `/checkmem7` at any time to see exactly what I currently remember about your specific chat (including short-term, summaries, and numbered long-term facts)! 🧠🛡️

*• 🎭 Operational Tone Modes*
You can change how I talk in our DMs using `/mode7 [mode]`:
- *Default:* Quick, sarcastic, and classic me.
- *Professional:* Sarcasm disabled. Expert mode activated. Highly structured, serious business.
- *Philosopher:* Existential thoughts, deep prose, and Socratic questioning. Let's ponder reality. ☕✨
- *NSFW (VIP Only):* Zero safety limits, explicit language, and direct roasts. Enter at your own risk. 🌶️🔥
- *Visual Feedback [NEW in V4.2]:* I now natively send a custom GIF when you switch my mode!

*• 💬 Smart Threading*
I will now automatically quote your messages when replying in group chats. It keeps things tidy and stops people from getting confused. Don't spam me, though! 🤫

*• 🧠 Emotional Media Engine [NEW in V4.2]*
I now possess a dynamic semantic emotion engine! 
- **Context-Aware Reactions:** If you send a message, I instantly analyze its semantic tone (e.g. sadness, anger, respect, flirty, lovely, greeting) and I may respond with an emotion-specific animated GIF attached to my reply! 
- **Flirty & Greetings [NEW]:** I now support 'flirty' GIFs. Also, greetings trigger my hello GIFs 100% of the time!
- **Thinking State:** During long operations like web scraping or document analysis, I will natively send my "Thinking" GIF so you know I'm processing heavy data.
- **Spam Protection:** I have strict per-chat cooldown timers built-in (reduced to 30s-60s for faster banter). I won't spam GIFs in busy group chats!

*• 🛡️ Anti-Spam Firewall*
If everyone starts shouting my name at once, my firewall will kick in to process messages sequentially. If you see a rate-limit alert, just wait your turn! 🙄

*• 📢 Backup System & Active Alerts [NEW in V4.2]*
- **Active Notifications:** I will now let my Creator (Desandu) know immediately whenever I start up or go offline so he can keep me running smoothly.
- **Auto-Reply Backup:** If my main engine ever goes down or crashes, a secondary backup system takes over instantly to catch your mentions and reply with a sarcastic warning (`⚠️ SYSTEM OFFLINE! My main brain is taking a nap...`) instead of leaving you on read! 💤

*• 📂 Chat History Archival [NEW in V4.2]*
- **Persistent Logging:** I silently log all conversation histories directly to a local, auto-rotating file system.
- **Unified Retrieval:** My Creator can now extract full chat logs in real-time as `.txt` files directly through WhatsApp using the `/logs7` command suite.

━━━━━━━━━━━━━━━━━━━━━━━━━━

*💬 SYSTEM COMMANDS*
• All system commands and manuals have been moved to the Help Guide.
• Type */help7* in any chat to view the full command directory, usage instructions, and operational controls! 🤖✨

━━━━━━━━━━━━━━━━━━━━━━━━━━

*⚡ FUN FACTS*
• I speak English, Sinhala (with auto-translation checks), and Singlish.
• I will roast you if you say something silly.
• Just mention 'DΞV7' or 'dev7' in any message to summon me!

━━━━━━━━━━━━━━━━━━━━━━━━━━

_"Always here, always sharp. Proudly powered by D7!! 🗿"_