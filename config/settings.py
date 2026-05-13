"""
Configuration settings for the WhatsApp AI Assistant.
"""

WHATSAPP_URL = "https://web.whatsapp.com"
LLM_MODEL = 'qwen3.5:4b'
SESSIONS_DIR = "sessions/"
DOWNLOADS_DIR = "downloads/"

ALLOWED_CHATS = [
    "My Number",
    "Appachchi",
    "Amma",
    "Johnny CICRA",
    "Danula CICRA",
    "Sam CICRA",
    "Thisathmee",
    "Abdullah CICRA",
    "Jonathan CICRA",
    "Thinul CICRA",
    "Shero CICRA",
    "Ashen CICRA",
    "Suwahas CICRA",
    "Ranil CICRA",
    "Pravinnash CICRA",
    "Parami Akka",
    "Ran TS",
    "Sanuka",
    "Sanuli Louvre",
    "Rumesh Mama",
    "Punchi",
    "Nilrundi Akka",
    "Pasindu Aiya CICRA",
    "Sirimath",
    "Santa Maria",
    "Aruna Mama",
    "Lithium",
    "Disitha Malli"
]

# List of group chats where the assistant should only reply if mentioned
GROUP_CHATS = [
    "Aradhana Kids", 
    "C1CR4 INTELLIGENCE",
    "TEAM DARKRON"
]

# Keywords required in ANY message (private or group) to trigger a DΞV7 reply
# All comparisons are case-insensitive
MENTION_TRIGGERS = [
    "DΞV7", 
    "dev7", 
    "D7", 
    "Desandu", 
    "Dessa",
    "Desa",
    "Desabandu"
]