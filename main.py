"""
Main entry point for the WhatsApp AI Assistant.
"""
import time
import re
from playwright.sync_api import sync_playwright

import os
from config.settings import SESSIONS_DIR, ALLOWED_CHATS, DOWNLOADS_DIR, GROUP_CHATS, MENTION_TRIGGERS

from core.whatsapp import (
    wait_for_whatsapp,
    find_allowed_unread_chat,
    open_chat_from_badge,
    get_recent_messages,
    close_active_chat,
    send_message
)
from core.llm import generate_reply
from core.utils import append_to_memory, log_activity, log_error, clear_memory, read_memory, log

def main():
    """
    The main execution loop for the assistant.
    Initializes the browser, logs into WhatsApp, and listens for new messages.
    """
    log("Starting DΞV7 WhatsApp Assistant...")
    
    with sync_playwright() as p:
        # Ensure downloads directory exists
        os.makedirs(DOWNLOADS_DIR, exist_ok=True)

        # Launch browser with persistent context
        browser = p.chromium.launch_persistent_context(
            user_data_dir=SESSIONS_DIR,
            headless=False,
            accept_downloads=True,
            downloads_path=os.path.abspath(DOWNLOADS_DIR)
        )

        page = browser.pages[0] if browser.pages else browser.new_page()

        # Handle downloads to keep original filenames
        def handle_download(download):
            save_path = os.path.join(DOWNLOADS_DIR, download.suggested_filename)
            download.save_as(save_path)
            log(f"[MAIN] ✓ File downloaded: {download.suggested_filename}")

        page.on("download", handle_download)

        # Navigate to WhatsApp and wait for the user to scan the QR code (or auto-login)
        wait_for_whatsapp(page)

        log("[MAIN] Listening for new messages from allowed chats...")
        try:
            while True:
                # Look for an unread badge from our allowed list (DM or Groups)
                all_monitored_chats = ALLOWED_CHATS + GROUP_CHATS
                unread_badge = find_allowed_unread_chat(page, all_monitored_chats)

                if unread_badge is None:
                    time.sleep(2)
                    continue

                log("\n[MAIN] ✓ Unread chat found. Opening...")
                open_chat_from_badge(unread_badge)

                # Wait until messages are actually loaded instead of a blind sleep
                try:
                    page.wait_for_selector('div[role="row"]', timeout=3000)
                except Exception:
                    pass  # If it times out, we continue anyway

                # Verify the opened chat name
                chat_name_element = page.locator('header span[dir="auto"]').first
                chat_name = chat_name_element.inner_text() if chat_name_element.count() > 0 else ""
                
                log(f"[MAIN] Chat opened: '{chat_name}'")

                if chat_name not in all_monitored_chats:
                    log(f"[MAIN] ✗ Wrong chat opened ({chat_name}). Not in allowed lists. Skipping.")
                    close_active_chat(page)
                    continue
                    
                log(f"[MAIN] ✓ Chat '{chat_name}' is allowed. Extracting messages...")

                # Extract conversation history
                recent_history = get_recent_messages(page, chat_name)

                if recent_history:
                    log(f"[MAIN] ✓ Messages extracted ({len(recent_history)} chars)")
                    log(f"[MAIN] Recent Conversation Context:\n{recent_history}")
                    
                    # Extract the last message text and sender
                    last_message = ""
                    last_sender = ""
                    lines = recent_history.strip().split('\n')
                    if lines:
                        last_line = lines[-1]
                        if ":" in last_line:
                            last_sender = last_line.split(":", 1)[0].strip()
                            last_message = last_line.split(":", 1)[1].strip()
                        else:
                            last_message = last_line

                    # Normalize sender — strip Unicode variants for comparison
                    is_owner = last_sender.strip() in ["DΞV7", "D7", "DEV7"]

                    log(f"[MAIN] Last message from '{last_sender}': '{last_message}'")
                    log(f"[MAIN] Is owner: {is_owner}")
                    log(f"[MAIN] Checking for commands...")
                    
                    # Check for /clear7 command (owner only)
                    if last_message.strip().lower() == "/clear7":
                        if is_owner:
                            log(f"[MAIN] ✓ /clear7 AUTHORIZED! Wiping memory for {chat_name}...")
                            clear_memory(chat_name)
                            confirmation = "[DΞV7]: *```MEMORY WIPED SUCCESSFULLY!```*"
                            send_message(page, confirmation)
                            log(f"[MAIN] ✓ Memory cleared for {chat_name}")
                            time.sleep(0.3)
                            close_active_chat(page)
                            continue
                        else:
                            log(f"[MAIN] ✗ /clear7 denied — sender '{last_sender}' is not the owner.")
                            send_message(page, f"[DΞV7]: Nice try, {last_sender}. You're not authorized to run that command. Only D7 can do that!!")
                            time.sleep(0.3)
                            close_active_chat(page)
                            continue

                    # Check for /memory7 command (owner only)
                    if last_message.strip().lower() == "/memory7":
                        if is_owner:
                            log(f"[MAIN] ✓ /memory7 AUTHORIZED! Reading memory for {chat_name}...")
                            memory_content = read_memory(chat_name)
                            if memory_content:
                                trimmed = memory_content[-1000:]
                                response = f"[DΞV7]: *```MEMORY:```*\n\n{trimmed}"
                            else:
                                response = "[DΞV7]: *```NO MEMORY STORED!```*"
                            send_message(page, response)
                            log(f"[MAIN] ✓ Memory displayed for {chat_name}")
                            time.sleep(0.3)
                            close_active_chat(page)
                            continue
                        else:
                            log(f"[MAIN] ✗ /memory7 denied — sender '{last_sender}' is not the owner.")
                            send_message(page, f"[DΞV7]: Nice try, {last_sender}. You're not authorized to run that command. Only D7 can do that!!")
                            time.sleep(0.3)
                            close_active_chat(page)
                            continue

                    # Check for /pause7 t command (owner only)
                    if last_message.strip().lower().startswith("/pause7"):
                        if is_owner:
                            parts = last_message.strip().split()
                            if len(parts) == 2 and parts[1].isdigit():
                                pause_mins = int(parts[1])
                                pause_secs = pause_mins * 60
                                log(f"[MAIN] ✓ /pause7 AUTHORIZED! Pausing for {pause_mins} minute(s)...")
                                send_message(page, f"[DΞV7]: *```PAUSED FOR {pause_mins} MINUTE(S). BACK SOON.```*")
                                time.sleep(0.3)
                                close_active_chat(page)
                                log(f"[MAIN] Sleeping for {pause_secs} seconds...")
                                time.sleep(pause_secs)
                                log(f"[MAIN] ✓ Pause complete. Resuming polling loop.")
                                continue
                            else:
                                log(f"[MAIN] ✗ /pause7 syntax invalid. Usage: /pause7 <minutes>")
                                send_message(page, "[DΞV7]: Wrong format. Use: /pause7 10 (where 10 is the number of minutes)")
                                time.sleep(0.3)
                                close_active_chat(page)
                                continue
                        else:
                            log(f"[MAIN] ✗ /pause7 denied — sender '{last_sender}' is not the owner.")
                            send_message(page, f"[DΞV7]: Nice try, {last_sender}. You're not authorized to run that command. Only D7 can do that!!")
                            time.sleep(0.3)
                            close_active_chat(page)
                            continue

                    # Trigger words are required in all chats — private and group
                    is_mentioned = any(trigger.lower() in last_message.lower() for trigger in MENTION_TRIGGERS)

                    if is_mentioned:
                        log(f"[MAIN] Trigger detected. Generating AI reply for '{chat_name}'...")
                        # Generate AI reply
                        reply = generate_reply(chat_name, recent_history)
                        log(f"[MAIN] ✓ AI reply generated")
                        log(f"[MAIN] Reply preview: {reply[:80]}..." if len(reply) > 80 else f"[MAIN] Reply: {reply}")
                        
                        # Append to memory and log activity
                        log(f"[MAIN] Saving to memory...")
                        append_to_memory(chat_name, recent_history, reply)
                        log(f"[MAIN] ✓ Memory updated for {chat_name}")
                        
                        # Send the generated message
                        log(f"[MAIN] Sending reply to WhatsApp...")
                        send_message(page, reply)
                        log(f"[MAIN] ✓ Reply sent to {chat_name}")
                        time.sleep(1)
                    else:
                        log(f"[MAIN] No trigger word found in '{chat_name}': '{last_message}'. Skipping.")
                else:
                    log("[MAIN] ✗ No messages found in chat.")

                log(f"[MAIN] Closing active chat...")
                # Close the active chat to detect new unread badges properly
                close_active_chat(page)
                log(f"[MAIN] Chat closed. Resuming polling loop.\n")
        except Exception as e:
            if "closed" in str(e).lower():
                log("[MAIN] ✗ Browser was closed. Assistant stopping...")
            else:
                log_error(f"Unexpected error in main loop: {e}")
                log(f"[MAIN] ✗ CRITICAL ERROR: {e}")

if __name__ == "__main__":
    main()
