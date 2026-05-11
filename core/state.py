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
            return json.load(f)
    except Exception:
        return default_state

def save_state(state):
    os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=4)
