import json
import os

from config.settings import ALLOWED_CHATS

STATE_FILE = "config/state.json"

default_state = {
    "is_enabled": True,
    "allowed_chats": list(ALLOWED_CHATS)
}

def load_state():
    if not os.path.exists(STATE_FILE):
        save_state(default_state)
        return default_state
    
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            
            # Automatically sync any new chats added to settings.py
            current_chats = data.get("allowed_chats", [])
            for chat in ALLOWED_CHATS:
                if chat not in current_chats:
                    current_chats.append(chat)
            data["allowed_chats"] = current_chats
            
            return data
    except Exception:
        return default_state

def save_state(state):
    os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=4)
