import json
import os
import importlib

import config.settings

STATE_FILE = "config/state.json"

def get_default_state():
    return {
        "is_enabled": True,
        "allowed_chats": list(config.settings.ALLOWED_CHATS)
    }

def load_state():
    # Dynamically reload settings.py to catch changes made while script is running
    importlib.reload(config.settings)
    allowed_chats = config.settings.ALLOWED_CHATS
    
    if not os.path.exists(STATE_FILE):
        default_state = get_default_state()
        save_state(default_state)
        return default_state
    
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            
            # Automatically sync any new chats added to settings.py
            current_chats = data.get("allowed_chats", [])
            modified = False
            for chat in allowed_chats:
                if chat not in current_chats:
                    current_chats.append(chat)
                    modified = True
                    
            data["allowed_chats"] = current_chats
            
            # Save it back so state.json updates immediately
            if modified:
                save_state(data)
                
            return data
    except Exception:
        return get_default_state()

def save_state(state):
    os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=4)
