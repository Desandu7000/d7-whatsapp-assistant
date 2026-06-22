import fs from 'fs';
import path from 'path';
import * as log from './logger.js';

// Debug bypass state for QA testing (per-chat)
const debugBypassChats = new Set();

export function setDebugBypass(chatJid, val) {
    if (val) {
        debugBypassChats.add(chatJid);
        log.system(`[EMOTION] Debug bypass ENABLED for chat: ${chatJid}`);
    } else {
        debugBypassChats.delete(chatJid);
        log.system(`[EMOTION] Debug bypass DISABLED for chat: ${chatJid}`);
    }
}

export function getDebugBypass(chatJid) {
    return debugBypassChats.has(chatJid);
}

// Paths
const MEDIA_ROOT = path.resolve('./images/Eva Brown');

// Cache GIF files in memory on boot to avoid constant disk reads
const mediaCache = {
    greeting: [],
    sad: [],
    sassy: [],
    lovely: [],
    laughing: [],
    respect: [],
    shocked: []
};

function loadMediaCache() {
    log.system('Loading Emotion Media Cache...');
    for (const emotion of Object.keys(mediaCache)) {
        const dirPath = path.join(MEDIA_ROOT, emotion);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }

        try {
            const files = fs.readdirSync(dirPath).filter(f => /\.(gif|mp4|jpg|jpeg|png|webp)$/i.test(f));
            mediaCache[emotion] = files;
            if (files.length > 0) {
                log.system(`Loaded ${files.length} media files for [${emotion}]`);
            }
        } catch (err) {
            log.error(`Failed to load media for ${emotion}: ${err.message}`);
        }
    }
}

// Load cache immediately on module init
loadMediaCache();

// ─── Semantic NLP Heuristics ──────────────────────────────
const HEURISTICS = {
    greeting: /(?<=^|[^a-zA-Z0-9])(hi|hii|hiii|hello|hey|yo|sup|hellooo|heyyy|whats up|what's up|greetings|gm|ge|gn|good morning|good afternoon|good evening|howdy|ayo|ayoo|wassup|wsg|heyo|heyy|heyoo|ello|hihi|namaste|konnichiwa|hola|bonjour|ahoy|bye|goodbye|see ya|cya|later|see you|take care|peace|ttyl|laterz|goodnight|night|nighty|byebye|tata|adios|cheerio|buhbye|catch you later|gotta go|im out|deuces)(?=$|[^a-zA-Z0-9])/i,
    sad: /(?<=^|[^a-zA-Z0-9])(sad|crying|cry|depressed|heartbroken|hurts|pain|sorry|lonely|upset|miserable|devastated|crushed|hopeless|worthless|empty|numb|unhappy|unlucky|suffering|shattered|grief|mourn|mourning|torn|wrecked|gutted|aching|abandoned|rejected|betrayed|broken|tragic|pathetic|terrible|awful|horrible|miss him|miss her|miss them|gone forever|never coming back|give up|tired of life|so done|hate myself|i cant)(?=$|[^a-zA-Z0-9])/i,
    sassy: /(?<=^|[^a-zA-Z0-9])(angry|mad|pissed|hate|fucking|bullshit|stupid|idiot|annoying|stfu|shut up|trash|furious|livid|raging|fuming|triggered|wtf|wth|fml|dumbass|asshole|bastard|moron|fool|clown|toxic|disgusting|pathetic|ridiculous|nonsense|garbage|useless|worthless|braindead|screw you|go away|leave me alone|piss off|get lost|drop dead|hukanawa|pakaya|balli|kariya|wesi|pissu|redda|modaya|kunu harpa|thoge amma|umbata hari|naraka|huththa|ponnaya|kellek wage|sass|sassy|attitude|🙄|💅🏼|duh|whatever|please|shade|tea|spill|bitch|pleaseee|bruh)(?=$|[^a-zA-Z0-9])/i,
    lovely: /(?<=^|[^a-zA-Z0-9])(love|beautiful|cute|sweet|amazing|miss you|hug|kiss|handsome|gorgeous|perfect|adorable|stunning|lovely|precious|darling|babe|baby|sweetheart|charming|angelic|dreamy|soulmate|crush|blushing|heart|hearts|cuddle|snuggle|loveyou|ily|ilysm|prettiest|cutest|sweetest|my everything|my world|queen|goddess|prince|princess|treasure|enchanting|captivating|radiant|breathtaking|flirty|wink|hottie|sexy|hot|horny|naughty|smash|daddy|mommy|xoxo|muah|smooch|irresistible|dating|girlfriend|boyfriend|romantic|make out|freaky|spicy|thicc|gyat)(?=$|[^a-zA-Z0-9])/i,
    laughing: /(?<=^|[^a-zA-Z0-9])(haha|hahaha|lmao|lol|rofl|hilarious|funny|lmfao|hehe|hehehe|lolol|lollll|dying|im dead|bruhhh|bruh|wheeze|cackling|screaming|crying laughing|joke|jokes|comedy|clown|meme|savage|ded|💀|xd|xdd|kekw|kek|bahahaha|ahaha|ahahaha|hahaaa|loool|lmaoo|lmaooo|omg im dead|i cant breathe|stop it|too funny|so funny|funniest)(?=$|[^a-zA-Z0-9])/i,
    respect: /(?<=^|[^a-zA-Z0-9])(king|boss|respect|grind|hustle|success|goat|legend|proud|win|won|congrats|congratulations|well done|nice job|good job|awesome|bravo|kudos|good going|well played|champion|champ|hero|beast|monster|elite|iconic|sigma|alpha|based|unstoppable|dominant|fire|flames|masterpiece|genius|prodigy|slayer|warrior|inspiration|role model|mvp|top tier|world class|unbeatable|salute|props|big ups|gg|wp|lets go|massive w|dub|w king|absolute unit)(?=$|[^a-zA-Z0-9])/i,
    shocked: /(?<=^|[^a-zA-Z0-9])(omg|shocked|shock|surprised|gasp|wtf|wth|fr|frfr|no way|unbelievable|crazy|wild|cannot believe|gasping|omfg|astonished|astounded|mind blown|jaw drop|shook|speechless)(?=$|[^a-zA-Z0-9])/i
};

const DISTRESS_PHRASES = /(?<=^|[^a-zA-Z0-9])(suicide|kill myself|want to die|end it all|can't take it anymore|mental breakdown|hopeless|give up on life)(?=$|[^a-zA-Z0-9])/i;

// ─── Probabilities ────────────────────────────────────────
const PROBABILITIES = {
    greeting: 1.0,
    sad: 0.25,
    sassy: 0.15,
    lovely: 0.35,
    laughing: 0.25,
    respect: 0.35,
    shocked: 0.30
};

// ─── Cooldown Tracking ────────────────────────────────────
// Tracks timestamp of last emotional GIF sent per chat
const cooldowns = new Map();
// Tracks recent message counts per chat to determine activity levels
const activityCache = new Map();

const BASE_COOLDOWN_MS = 30 * 1000; // 30 secs
const ACTIVE_COOLDOWN_MS = 60 * 1000; // 1 min

function updateActivity(chatJid) {
    const now = Date.now();
    const data = activityCache.get(chatJid) || { count: 0, lastMessage: now };

    // Reset if it's been more than 2 minutes since last message
    if (now - data.lastMessage > 2 * 60 * 1000) {
        data.count = 1;
    } else {
        data.count += 1;
    }

    data.lastMessage = now;
    activityCache.set(chatJid, data);
    return data.count;
}

/**
 * Gets a random GIF file from the cache for a specific emotion.
 * @param {string} emotion 
 * @returns {string|null} Absolute path to the GIF file, or null if none available.
 */
export function getEmotionMedia(emotion) {
    const files = mediaCache[emotion];
    if (!files || files.length === 0) return null;

    const randomFile = files[Math.floor(Math.random() * files.length)];
    return path.join(MEDIA_ROOT, emotion, randomFile);
}

/**
 * Analyzes the message text and determines if an emotional GIF should be sent.
 * @param {string} text - The raw message text from the user.
 * @param {string} chatJid - The JID of the chat.
 * @returns {string|null} - The absolute path of the selected GIF, or null if no GIF should be sent.
 */
export function evaluateMessage(userText, aiText, chatJid) {
    const msgCount = updateActivity(chatJid);
    const now = Date.now();
    const isBypassed = getDebugBypass(chatJid);
    const combinedText = (userText + ' ' + aiText).toLowerCase();

    // 1. Distress Bypass Check
    if (DISTRESS_PHRASES.test(combinedText)) {
        log.system(`[EMOTION] Severe distress detected in ${chatJid}! Bypassing cooldowns.`);
        cooldowns.set(chatJid, now);
        return getEmotionMedia('sad'); // Sends sad/supportive media natively
    }

    // 1.5. Greeting Override (Bypasses cooldown, 100% chance, no cooldown set)
    // Only check greetings on the USER's message to prevent AI's "Yo" replies from triggering it
    if (HEURISTICS.greeting.test(userText)) {
        log.system(`[EMOTION] Greeting detected in user message for ${chatJid}! Bypassing cooldowns.`);
        return getEmotionMedia('greeting');
    }

    // 2. Cooldown Check
    const lastSent = cooldowns.get(chatJid) || 0;
    const requiredCooldown = msgCount > 10 ? ACTIVE_COOLDOWN_MS : BASE_COOLDOWN_MS;

    if (!isBypassed && (now - lastSent < requiredCooldown)) {
        return null;
    }

    // 3. Heuristic Semantic Scoring
    let detectedEmotion = null;

    const checks = ['sad', 'sassy', 'lovely', 'laughing', 'respect', 'shocked'];
    for (const emotion of checks) {
        if (HEURISTICS[emotion].test(combinedText)) {
            detectedEmotion = emotion;
            break;
        }
    }

    if (!detectedEmotion) return null;

    // 4. Probability Roll
    const chance = isBypassed ? 1.0 : (PROBABILITIES[detectedEmotion] || 0);
    const roll = Math.random();

    if (roll <= chance) {
        log.system(`[EMOTION] Roll WIN for '${detectedEmotion}' (${(roll * 100).toFixed(1)}% <= ${(chance * 100).toFixed(1)}%) in ${chatJid}`);
        const mediaPath = getEmotionMedia(detectedEmotion);
        if (mediaPath) {
            cooldowns.set(chatJid, now);
            return mediaPath;
        }
    }

    return null;
}
