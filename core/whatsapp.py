"""
WhatsApp Web automation and interaction module using Playwright.
"""
import time
from config.settings import WHATSAPP_URL

def wait_for_whatsapp(page):
    """
    Navigates to WhatsApp Web and waits for it to load.
    
    Args:
        page (Page): The Playwright page object.
    """
    print("Waiting for WhatsApp to load...")
    page.goto(WHATSAPP_URL)
    time.sleep(10)

def find_allowed_unread_chat(page, allowed_chats):
    """
    Finds an unread chat from the allowed list.
    
    Args:
        page (Page): The Playwright page object.
        allowed_chats (list): List of allowed chat names.
        
    Returns:
        Locator: The locator for the unread chat badge, or None if not found.
    """
    # We want a row that has an unread badge AND has the text of one of the allowed chats
    for chat_name in allowed_chats:
        # We use a broad selector for the unread indicator because WhatsApp uses 
        # different elements (spans, divs, svgs) and attributes (aria-label, data-icon) 
        # for naturally unread vs manually unread chats.
        unread_indicator = '[aria-label*="unread" i], [data-icon*="unread" i]'
        
        selectors = [
            f'div[role="listitem"]:has(span[title="{chat_name}"]):has({unread_indicator})',
            f'div[role="row"]:has(span[title="{chat_name}"]):has({unread_indicator})',
            # Fallback using has-text in case the title attribute is missing
            f'div[role="listitem"]:has-text("{chat_name}"):has({unread_indicator})',
            f'div[role="row"]:has-text("{chat_name}"):has({unread_indicator})',
        ]
        
        for selector in selectors:
            # We only want elements inside the chat list to avoid UI buttons
            pane_locator = page.locator('#pane-side').locator(selector)
            if pane_locator.count() > 0:
                return pane_locator.first
                
            # Fallback if pane-side isn't found
            locator = page.locator(selector)
            if locator.count() > 0:
                return locator.first

    return None

def open_chat_from_badge(chat_row):
    """
    Clicks on the given chat row to open the conversation.
    
    Args:
        chat_row (Locator): The Playwright locator for the chat row.
    """
    # Click the actual chat row (listitem/row) instead of the badge
    try:
        chat_row.click()
    except Exception:
        chat_row.click(force=True)

def get_recent_messages(page, chat_name):
    """
    Extracts the recent message history from the active chat.
    
    Args:
        page (Page): The Playwright page object.
        chat_name (str): The name of the active chat.
        
    Returns:
        str: A formatted string of recent messages, or None if no messages are found.
    """
    rows = page.locator('div[role="row"]')
    count = rows.count()
    
    if count == 0:
        return None
        
    history = []
    # Get up to the last 7 messages for context
    start = max(0, count - 7)
    
    for i in range(start, count):
        row = rows.nth(i)
        
        msg_in = row.locator('div.message-in')
        msg_out = row.locator('div.message-out')
        
        if msg_in.count() > 0:
            text = msg_in.first.inner_text().strip()
            lines = text.split('\n')
            if len(lines) > 1 and ':' in lines[-1]:
                text = '\n'.join(lines[:-1])
            if text:
                history.append(f"{chat_name}: {text.strip()}")
        elif msg_out.count() > 0:
            text = msg_out.first.inner_text().strip()
            lines = text.split('\n')
            if len(lines) > 1 and ':' in lines[-1]:
                text = '\n'.join(lines[:-1])
            if text:
                history.append(f"DΞV7: {text.strip()}")
                
    if not history:
        return None
        
    return "\n".join(history)

def close_active_chat(page):
    """
    Closes the active chat by pressing the Escape key.
    
    Args:
        page (Page): The Playwright page object.
    """
    print("Closing active chat to wait for new messages...")
    # Pressing Escape clears the active chat in WhatsApp Web
    page.keyboard.press("Escape")

def send_message(page, reply):
    """
    Types and sends a message to the active chat.
    
    Args:
        page (Page): The Playwright page object.
        reply (str): The message to send.
    """
    print("Sending message...")
    input_box = page.locator('footer div[contenteditable="true"]').first
    input_box.click()
    input_box.fill(reply)
    time.sleep(0.5)  # Wait a split second for React to register the text
    input_box.press("Enter")
    print("Message sent successfully!")