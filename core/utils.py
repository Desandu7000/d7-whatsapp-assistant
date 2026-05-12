"""
Utility functions for the WhatsApp AI Assistant.
"""
import os
import re
from datetime import datetime

def sanitize_filename(name):
    """Remove invalid characters to make a safe filename."""
    return re.sub(r'[\\/*?:"<>|]', "", name).strip()

def append_to_memory(chat_name, history, reply):
    """Saves the conversation interaction to the chat's specific memory file."""
    os.makedirs('memory', exist_ok=True)
    safe_name = sanitize_filename(chat_name)
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    
    with open(f'memory/{safe_name}.txt', 'a', encoding='utf-8') as f:
        f.write(f"[{timestamp}] Context:\n{history}\n")
        f.write(f"[{timestamp}] DΞV7: {reply}\n\n")

def get_memory(chat_name, lines=50):
    """Retrieves recent memory context for the chat."""
    safe_name = sanitize_filename(chat_name)
    filepath = f'memory/{safe_name}.txt'
    
    if not os.path.exists(filepath):
        return ""
        
    try:
        with open(filepath, 'r', encoding='utf-8') as f:
            content = f.readlines()
        return "".join(content[-lines:])
    except Exception:
        return ""

def clear_memory(chat_name):
    """Deletes the memory file for a specific chat."""
    safe_name = sanitize_filename(chat_name)
    filepath = f'memory/{safe_name}.txt'
    if os.path.exists(filepath):
        os.remove(filepath)
        return True
    return False

def read_memory(chat_name):
    """Reads and returns the full memory file content for a specific chat."""
    safe_name = sanitize_filename(chat_name)
    filepath = f'memory/{safe_name}.txt'
    if not os.path.exists(filepath):
        return None
    try:
        with open(filepath, 'r', encoding='utf-8') as f:
            return f.read().strip()
    except Exception:
        return None

def log_activity(msg):
    """Logs general activity events."""
    os.makedirs('logs', exist_ok=True)
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with open('logs/activity.log', 'a', encoding='utf-8') as f:
        f.write(f"[{timestamp}] {msg}\n")

def log(msg):
    """Prints to terminal AND writes to the activity log simultaneously."""
    print(msg)
    log_activity(msg)
        
def log_error(msg):
    """Logs errors specifically."""
    os.makedirs('logs', exist_ok=True)
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with open('logs/error.log', 'a', encoding='utf-8') as f:
        f.write(f"[{timestamp}] ERROR: {msg}\n")
