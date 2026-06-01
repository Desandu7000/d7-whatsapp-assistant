/**
 * Configuration settings for the DΞV7 WhatsApp AI Assistant v4.1
 * 
 * MIGRATION NOTE: Contacts now use WhatsApp JIDs instead of display names.
 * Private chats:  <countrycode><number>@s.whatsapp.net  (e.g., 94771234567@s.whatsapp.net)
 * Group chats:    <groupid>@g.us
 * 
 * To discover JIDs, run the bot and check the console logs — every incoming
 * message prints the sender's JID automatically.
 */

export default {

    // ─── LM Studio Configuration ──────────────────────────────────────
    LM_STUDIO_URL: 'http://127.0.0.1:1234/v1/chat/completions',
    LM_STUDIO_MODEL: 'qwen3.5-4b-uncensored-hauhaucs-aggressive',

    // ─── Directory Paths ──────────────────────────────────────────────
    SESSIONS_DIR: './sessions/auth',
    DOWNLOADS_DIR: './downloads',
    MEMORY_DIR: './memory',
    LOGS_DIR: './logs',

    // ─── Owner Configuration ──────────────────────────────────────────
    // The owner's primary WhatsApp JID (used to receive /contact7 alerts)
    OWNER_JID: '94777978731@s.whatsapp.net',

    // Any secondary JIDs or @lid identifiers that the owner uses
    OWNER_ALIASES: ['122063490650342@lid'],

    // ─── VIP / Moderator Configuration ────────────────────────────────
    // Add JIDs here to give them access to VIP QA/Testing commands
    MODERATOR_JIDS: ['63363736420511@lid'],

    // ─── Allowed Private Chats ────────────────────────────────────────
    // Only messages from these JIDs will be processed in DMs
    // Leave empty to allow ALL private chats (not recommended)
    ALLOWED_CHATS: [
        // '94771234567@s.whatsapp.net',  // My Number
        // '94712345678@s.whatsapp.net',  // Appachchi
    ],

    // ─── Monitored Group Chats ────────────────────────────────────────
    GROUP_CHATS: [
        // '120363045555555555@g.us',  // Aradhana Kids
    ],

    // ─── Contact Display Names ────────────────────────────────────────
    // Maps JIDs to human-readable names for logs and memory filenames
    // If a JID is not listed here, the bot uses pushName or phone number
    CONTACT_NAMES: {
        // '94771234567@s.whatsapp.net': 'My Number',
        // '94712345678@s.whatsapp.net': 'Appachchi',
    },

    // ─── Trigger Words ────────────────────────────────────────────────
    // Case-insensitive — required in ALL messages (private & group)
    MENTION_TRIGGERS: [
        'DΞV7', 'dev7', 'D7', 'Desandu', 'Dessa', 'Desa', 'Desabandu'
    ],

    // ─── Reply Behavior ───────────────────────────────────────────────
    MESSAGE_BUFFER_SIZE: 7,      // Recent messages kept in-memory per chat
    FIREWALL_LIMIT: 7,           // Maximum concurrent active pipeline requests per chat

    // ─── Tor Configuration ────────────────────────────────────────────
    TOR_ENABLED: true,
    TOR_PROXY_URL: 'socks5h://127.0.0.1:9050', // Set to 'socks5h://127.0.0.1:9150' if using Tor Browser

    // ─── LLM Generation Parameters ───────────────────────────────────
    LLM_TEMPERATURE: 0.5,
    LLM_MAX_TOKENS: 4096,
    LLM_TOP_P: 0.9,
    LLM_FREQUENCY_PENALTY: 0.4,  // Equivalent to Ollama repeat_penalty ~1.2
    LLM_PRESENCE_PENALTY: 0.6,
};
