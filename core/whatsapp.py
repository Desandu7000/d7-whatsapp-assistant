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
    # Wait for the chat list to appear instead of a blind sleep
    try:
        page.wait_for_selector('#pane-side', timeout=20000)
        print("WhatsApp loaded successfully.")
    except Exception:
        print("WhatsApp load timeout — continuing anyway.")

def strip_timestamps(text):
    """
    Removes one or more WhatsApp timestamps from the end of a string.
    Handles concatenated timestamps like 'Message01:0701:07'.
    """
    # Matches patterns like 10:05 PM, 22:05, 10:0501:07 at the end of the string
    pattern = r'(\d{1,2}:\d{2}(\s?[APap][Mm])?)+$'
    return re.sub(pattern, "", text).strip()

def extract_whatsapp_text(element):
    """
    Extracts text from a WhatsApp message element, replacing emoji images with their alt text.
    """
    try:
        return element.evaluate("""(node) => {
            let text = "";
            const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
                acceptNode: (n) => {
                    if (n.nodeType === Node.ELEMENT_NODE) {
                        // Skip the status/timestamp/read-receipt area
                        const cls = (n.className || "").toString().toLowerCase();
                        const id = (n.id || "").toString().toLowerCase();
                        if (cls.includes('status') || cls.includes('meta') || cls.includes('time') || id.includes('status')) {
                           return NodeFilter.FILTER_REJECT;
                        }
                        // Skip elements that look like UI icons
                        if (n.getAttribute('data-icon')) return NodeFilter.FILTER_REJECT;
                    }
                    return NodeFilter.FILTER_ACCEPT;
                }
            }, false);
            let n;
            while (n = walk.nextNode()) {
                if (n.nodeType === Node.TEXT_NODE) {
                    text += n.textContent;
                } else if (n.nodeName === 'IMG') {
                    const alt = n.getAttribute('alt');
                    // Emojis are images with the emoji character in the alt attribute
                    const isEmoji = n.classList.contains('wa-emoji') || (alt && alt.length <= 4);
                    if (isEmoji && alt) text += alt;
                } else if (n.nodeName === 'BR') {
                    text += "\\n";
                }
            }
            return text;
        }""")
    except Exception:
        return element.inner_text()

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
    # Get up to the last 3 messages for context (permanent memory is 5x = 15 lines)
    start = max(0, count - 3)
    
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
            # 1. Try to get text from the specific content area first to avoid UI text
            text_el = target.locator('span.selectable-text').first
            if text_el.count() > 0:
                raw_text = extract_whatsapp_text(text_el).strip()
            else:
                raw_text = extract_whatsapp_text(target).strip()
            
            # 2. Detect images that are NOT emojis or UI icons (read receipts)
            all_imgs = target.locator('img')
            has_real_img = False
            for j in range(all_imgs.count()):
                img = all_imgs.nth(j)
                cls = (img.get_attribute("class") or "").lower()
                icon = (img.get_attribute("data-icon") or "").lower()
                alt = (img.get_attribute("alt") or "").lower()
                
                # Emojis have alt text of 1-4 chars. UI icons have 'check' or 'status'.
                is_emoji = "emoji" in cls or (alt and len(alt) <= 4)
                is_ui_icon = "check" in icon or "check" in cls or "status" in cls or "time" in cls or "check" in alt
                
                if not is_emoji and not is_ui_icon:
                    has_real_img = True
                    break

            has_audio = target.locator('[data-icon*="audio"], [data-icon*="ptt"]').count() > 0
            has_video = target.locator('[data-icon*="video"]').count() > 0
            
            text = ""
            
            # 3. Handle Text Cleaning
            if raw_text:
                text = strip_timestamps(raw_text)

            # 4. Handle Media Labeling
            media_label = ""
            if has_audio:
                media_label = "[Voice Note]"
            elif has_video:
                media_label = "[Video]"
            elif has_real_img:
                # Differentiate Photo vs Sticker
                html = target.inner_html().lower()
                if "sticker" in html or "data-icon=\"sticker\"" in html:
                    media_label = "[Sticker]"
                else:
                    media_label = "[Photo]"
            
            # 5. Combine Media Label and Text
            final_content = ""
            if media_label:
                # Only add the media label if it's a sticker or if text is short/absent
                if media_label == "[Sticker]" or not text or len(text) < 5:
                    final_content = f"{media_label} {text}".strip()
                else:
                    final_content = f"{media_label} {text}".strip()
            else:
                final_content = text
            
            # 6. Final double-check to remove any stubborn timestamps
            if final_content:
                final_content = strip_timestamps(final_content)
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
    input_box.press("End")  # Forces React to register the filled text
    time.sleep(0.2)          # Minimal safety buffer before sending
    input_box.press("Enter")
    print("Message sent successfully!")