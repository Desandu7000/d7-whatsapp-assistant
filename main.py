"""
Main entry point for the WhatsApp AI Assistant.
"""
import time
import re
from playwright.sync_api import sync_playwright

from config.settings import SESSIONS_DIR, ALLOWED_CHATS

from core.whatsapp import (
    wait_for_whatsapp,
    find_allowed_unread_chat,
    open_chat_from_badge,
    get_recent_messages,
    close_active_chat,
    send_message
)
from core.llm import generate_reply
from core.utils import append_to_memory, log_activity, log_error, clear_memory, read_memory

def main():
    """
    The main execution loop for the assistant.
    Initializes the browser, logs into WhatsApp, and listens for new messages.
    """
    print("Starting DΞV7 WhatsApp Assistant...")
    
    with sync_playwright() as p:
        # Launch browser with persistent context to keep login session
        browser = p.chromium.launch_persistent_context(
            user_data_dir=SESSIONS_DIR,
            headless=False
        )

        page = browser.pages[0] if browser.pages else browser.new_page()

        # Navigate to WhatsApp and wait for the user to scan the QR code (or auto-login)
        wait_for_whatsapp(page)

        print("Listening for new messages from allowed chats...")
        while True:
            allowed_chats = ALLOWED_CHATS
            is_enabled = True

            # Look for an unread badge from our allowed list
            unread_badge = find_allowed_unread_chat(page, allowed_chats)

            if unread_badge is None:
                time.sleep(5)
                continue

            print("\nAllowed unread chat found. Opening it...")
            open_chat_from_badge(unread_badge)

            time.sleep(3)

            # Verify the opened chat name
            chat_name_element = page.locator('header span[dir="auto"]').first
            chat_name = chat_name_element.inner_text() if chat_name_element.count() > 0 else ""
            
            print(f"\nOpened chat: {chat_name}")

            if chat_name not in allowed_chats:
                msg = f"Warning: Opened wrong chat ({chat_name})! Skipping."
                print(msg)
                log_activity(msg)
                close_active_chat(page)
                continue
                
            if not is_enabled:
                msg = f"DΞV7 is currently DISABLED. Ignoring message from {chat_name}."
                print(msg)
                log_activity(msg)
                close_active_chat(page)
                continue

            # Extract conversation history
            recent_history = get_recent_messages(page, chat_name)

            if recent_history:
                print(f"\nRecent Conversation Context:\n{recent_history}\n")
                
                # Extract the last message text
                last_message = ""
                lines = recent_history.strip().split('\n')
                if lines:
                    last_line = lines[-1]
                    if ":" in last_line:
                        last_message = last_line.split(":", 1)[1].strip()
                    else:
                        last_message = last_line
                
                # Check for /clear7 command
                if last_message.strip().lower() == "/clear7":
                    print(f"Clear command received from {chat_name}. Wiping memory...")
                    clear_memory(chat_name)
                    confirmation = "[DΞV7]: Memory wiped!! I've forgotten our past conversations for this chat..."
                    send_message(page, confirmation)
                    log_activity(f"Memory cleared for {chat_name}")
                    time.sleep(1)
                    close_active_chat(page)
                    continue

                # Check for /memory7 command
                if last_message.strip().lower() == "/memory7":
                    print(f"Memory command received from {chat_name}. Reading memory...")
                    memory_content = read_memory(chat_name)
                    if memory_content:
                        # Trim to last 1000 chars to avoid message size issues
                        trimmed = memory_content[-1000:]
                        response = f"[DΞV7]: Here's what I remember about this chat:\n\n{trimmed}"
                    else:
                        response = "[DΞV7]: I have no memory stored for this chat yet!!"
                    send_message(page, response)
                    log_activity(f"Memory displayed for {chat_name}")
                    time.sleep(1)
                    close_active_chat(page)
                    continue

                # Check if AI was mentioned or a greeting was used
                # last_msg_lower = last_message.lower()
                # ... (rest of the commented out logic)

                if True: # is_mentioned or is_greeting: (Bypassed for automatic mode)
                    # Generate AI reply
                    reply = generate_reply(chat_name, recent_history)
                    print(f"AI Reply:\n{reply}\n")
                    
                    # Append to memory and log activity
                    append_to_memory(chat_name, recent_history, reply)
                    log_activity(f"Replied to {chat_name}")
                    
                    # Send the generated message
                    send_message(page, reply)
                    time.sleep(1)  # Give it 1 second to send before closing
                else:
                    print(f"No trigger found in: '{last_message}'. Skipping.")
            else:
                print("No messages found.")

            # Close the active chat to detect new unread badges properly
            close_active_chat(page)

if __name__ == "__main__":
    main()
