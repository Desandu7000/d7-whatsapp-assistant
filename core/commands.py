import telebot
from threading import Thread
import time

from config.settings import TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_ID
from core.state import load_state, save_state

bot = None

def init_telegram_bot():
    global bot
    if not TELEGRAM_BOT_TOKEN or not TELEGRAM_ADMIN_ID:
        print("Telegram Bot Token or Admin ID is missing. Remote control disabled.")
        return

    bot = telebot.TeleBot(TELEGRAM_BOT_TOKEN)

    def is_admin(message):
        return str(message.from_user.id) == str(TELEGRAM_ADMIN_ID)

    @bot.message_handler(commands=['start', 'help'])
    def send_welcome(message):
        if not is_admin(message):
            return
        help_text = (
            "🤖 DΞV7 Remote Control 🤖\n\n"
            "/status - Check current status\n"
            "/enable - Enable WhatsApp replies\n"
            "/disable - Disable WhatsApp replies\n"
            "/whitelist - View allowed chats\n"
            "/add <chat_name> - Add to whitelist\n"
            "/remove <chat_name> - Remove from whitelist"
        )
        bot.reply_to(message, help_text)

    @bot.message_handler(commands=['status'])
    def send_status(message):
        if not is_admin(message): return
        state = load_state()
        status = "🟢 ENABLED" if state["is_enabled"] else "🔴 DISABLED"
        bot.reply_to(message, f"DΞV7 Status: {status}")

    @bot.message_handler(commands=['enable'])
    def enable_bot(message):
        if not is_admin(message): return
        state = load_state()
        state["is_enabled"] = True
        save_state(state)
        bot.reply_to(message, "✅ DΞV7 is now ENABLED.")

    @bot.message_handler(commands=['disable'])
    def disable_bot(message):
        if not is_admin(message): return
        state = load_state()
        state["is_enabled"] = False
        save_state(state)
        bot.reply_to(message, "🛑 DΞV7 is now DISABLED.")

    @bot.message_handler(commands=['whitelist'])
    def view_whitelist(message):
        if not is_admin(message): return
        state = load_state()
        chats = "\n".join([f"- {c}" for c in state["allowed_chats"]])
        if not chats:
            chats = "Whitelist is empty."
        bot.reply_to(message, f"📋 Whitelisted Chats:\n{chats}")

    @bot.message_handler(commands=['add'])
    def add_to_whitelist(message):
        if not is_admin(message): return
        chat_name = message.text.replace("/add ", "").strip()
        if not chat_name or chat_name == "/add":
            bot.reply_to(message, "Usage: /add <chat_name>")
            return
            
        state = load_state()
        if chat_name not in state["allowed_chats"]:
            state["allowed_chats"].append(chat_name)
            save_state(state)
            bot.reply_to(message, f"➕ Added '{chat_name}' to whitelist.")
        else:
            bot.reply_to(message, f"'{chat_name}' is already in the whitelist.")

    @bot.message_handler(commands=['remove'])
    def remove_from_whitelist(message):
        if not is_admin(message): return
        chat_name = message.text.replace("/remove ", "").strip()
        if not chat_name or chat_name == "/remove":
            bot.reply_to(message, "Usage: /remove <chat_name>")
            return
            
        state = load_state()
        if chat_name in state["allowed_chats"]:
            state["allowed_chats"].remove(chat_name)
            save_state(state)
            bot.reply_to(message, f"➖ Removed '{chat_name}' from whitelist.")
        else:
            bot.reply_to(message, f"'{chat_name}' is not in the whitelist.")

    def run_bot():
        while True:
            try:
                print("Starting Telegram remote control bot...")
                bot.polling(none_stop=True)
            except Exception as e:
                print(f"Telegram bot error: {e}")
                time.sleep(15)

    # Start polling in a separate thread so it doesn't block the WhatsApp loop
    t = Thread(target=run_bot, daemon=True)
    t.start()
