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
    """Saves the last exchange as clean dialogue lines (no timestamps, no noise)."""
    os.makedirs('memory', exist_ok=True)
    safe_name = sanitize_filename(chat_name)

    # Extract only the last incoming message from history to store as the user turn
    last_user_line = ""
    lines = history.strip().split('\n')
    for line in reversed(lines):
        line = line.strip()
        # Skip blank lines and DΞV7's own lines
        if line and not line.lower().startswith("dΞv7:") and not line.lower().startswith("dev7:"):
            last_user_line = line
            break

    # Strip [DΞV7]: prefix from reply before storing
    clean_reply = reply.strip()
    for prefix in ["[DΞV7]: ", "[DΞV7]:", "DΞV7: ", "DΞV7:"]:
        if clean_reply.startswith(prefix):
            clean_reply = clean_reply[len(prefix):].strip()
            break

    with open(f'memory/{safe_name}.txt', 'a', encoding='utf-8') as f:
        if last_user_line:
            f.write(f"{last_user_line}\n")
        f.write(f"DΞV7: {clean_reply}\n\n")

def get_memory(chat_name, lines=30):
    """Retrieves recent memory as clean dialogue lines."""
    safe_name = sanitize_filename(chat_name)
    filepath = f'memory/{safe_name}.txt'

    if not os.path.exists(filepath):
        return ""

    try:
        with open(filepath, 'r', encoding='utf-8') as f:
            content = f.readlines()
        return "".join(content[-lines:]).strip()
    except Exception:
        return ""

def clear_memory(chat_name):
    """Soft-deletes the memory file by archiving it (not permanently deleted)."""
    safe_name = sanitize_filename(chat_name)
    filepath = f'memory/{safe_name}.txt'
    if not os.path.exists(filepath):
        return False
    # Move to archive folder with a timestamp so it can be recovered
    archive_dir = 'memory/archive'
    os.makedirs(archive_dir, exist_ok=True)
    timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    archive_path = f'{archive_dir}/{safe_name}_{timestamp}.txt'
    os.rename(filepath, archive_path)
    return True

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
