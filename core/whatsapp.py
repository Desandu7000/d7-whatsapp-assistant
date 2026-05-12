"""
WhatsApp Web automation and interaction module using Playwright.
"""
import re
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

def is_timestamp(text):
    """
    Checks if a string is likely just a WhatsApp timestamp.
    """
    # Matches patterns like 10:05 PM, 22:05, 10:05 am, etc.
    pattern = r'^\d{1,2}:\d{2}(\s?[APap][Mm])?$'
    return bool(re.match(pattern, text.strip()))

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
        
        target = None
        role = ""
        if msg_in.count() > 0:
            target = msg_in.first
            role = chat_name
        elif msg_out.count() > 0:
            target = msg_out.first
            role = "DΞV7"

        if target:
            # Get all text from the message container
            raw_text = target.inner_text().strip()
            
            # Media detection flags
            has_img = target.locator('img').count() > 0
            has_audio = target.locator('[data-icon*="audio"], [data-icon*="ptt"]').count() > 0
            has_video = target.locator('[data-icon*="video"]').count() > 0
            
            text = ""
            
            # 1. Handle Text Extraction and Cleaning
            if raw_text:
                lines = raw_text.split('\n')
                if len(lines) > 0 and is_timestamp(lines[-1]):
                    if len(lines) == 1:
                        text = "" # Only timestamp, we'll check media below
                    else:
                        text = "\n".join(lines[:-1]).strip()
                else:
                    text = raw_text

            # 2. Handle Media Labeling
            media_label = ""
            if has_audio:
                media_label = "[Voice Note]"
            elif has_video:
                media_label = "[Video]"
            elif has_img:
                # Try to see if it's just an emoji first
                emoji_el = target.locator('img[alt]').first
                is_pure_emoji = False
                if emoji_el.count() > 0:
                    # If it's an emoji class or has alt text and we have no other text
                    alt = emoji_el.get_attribute("alt")
                    if alt and (not text or alt == text):
                        text = alt
                        is_pure_emoji = True
                
                if not is_pure_emoji:
                    # Differentiate Photo vs Sticker
                    html = target.inner_html().lower()
                    if "sticker" in html or "data-icon=\"sticker\"" in html:
                        media_label = "[Sticker]"
                    else:
                        media_label = "[Photo]"
            
            # 3. Combine Media Label and Text
            final_content = ""
            if media_label:
                final_content = f"{media_label} {text}".strip()
            else:
                final_content = text
            
            if final_content:
                history.append(f"{role}: {final_content}")
                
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