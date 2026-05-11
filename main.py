"""
Main entry point for the WhatsApp AI Assistant.
"""
import time
from playwright.sync_api import sync_playwright

from config.settings import ALLOWED_CHATS, SESSIONS_DIR
from core.whatsapp import (
    wait_for_whatsapp,
    find_allowed_unread_chat,
    open_chat_from_badge,
    get_recent_messages,
    close_active_chat,
    send_message
)
from core.llm import generate_reply
from core.utils import log_conversation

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
            # Look for an unread badge from our allowed list
            unread_badge = find_allowed_unread_chat(page, ALLOWED_CHATS)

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

            if chat_name not in ALLOWED_CHATS:
                print("Warning: Opened wrong chat! Skipping.")
                close_active_chat(page)
                continue

            # Extract conversation history
            recent_history = get_recent_messages(page, chat_name)

            if recent_history:
                print(f"\nRecent Conversation Context:\n{recent_history}\n")
                
                # Generate AI reply
                reply = generate_reply(chat_name, recent_history)
                print(f"AI Reply:\n{reply}\n")
                
                # Log the context and reply for debugging
                log_conversation(chat_name, recent_history, reply)
                
                # Send the generated message
                send_message(page, reply)
                time.sleep(1)  # Give it 1 second to send before closing
            else:
                print("No messages found.")

            # Close the active chat to detect new unread badges properly
            close_active_chat(page)

if __name__ == "__main__":
    main()
