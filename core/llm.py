"""
Large Language Model (LLM) integration module using Ollama.
"""
import os
from ollama import chat
from config.settings import LLM_MODEL


from core.utils import get_memory

def generate_reply(chat_name, history):
    """
    Generates an AI reply using the specified LLM model.
    
    Args:
        chat_name (str): The name of the person being chatted with.
        history (str): The recent conversation history.
        
    Returns:
        str: The generated response from the AI.
    """
    # Load the system prompt dynamically
    prompt_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'prompts', 'system_prompt.txt')
    try:
        with open(prompt_path, 'r', encoding='utf-8') as f:
            system_prompt = f.read()
    except Exception as e:
        print(f"Error loading prompt: {e}")
        system_prompt = "You are DΞV7, D7's assistant. Reply naturally and briefly."

    # Load the creator note
    creator_note_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'prompts', 'creator_note.txt')
    try:
        with open(creator_note_path, 'r', encoding='utf-8') as f:
            creator_note = f.read()
            system_prompt += "\n\n" + creator_note
    except Exception as e:
        print(f"Error loading creator note: {e}")

    # Load the Singlish dictionary
    singlish_dict_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'prompts', 'singlish_dictionary.txt')
    try:
        with open(singlish_dict_path, 'r', encoding='utf-8') as f:
            singlish_dict = f.read()
            system_prompt += "\n\n--- SINGLISH CONTEXT ---\n" + singlish_dict
    except Exception as e:
        print(f"Error loading Singlish dictionary: {e}")

    user_prompt = f"You are currently chatting with: {chat_name}\n\n"
    
    past_memory = get_memory(chat_name, lines=15)
    if past_memory:
        user_prompt += f"--- Past Memory Context ---\n{past_memory}\n"

    user_prompt += f"--- Recent Conversation ---\n{history}\n\n"
    user_prompt += f"Now, respond naturally to {chat_name}'s last message as DΞV7. Use ONLY English or Singlish, never Sinhala."

    response = chat(
        model=LLM_MODEL,
        messages=[
            {
                'role': 'system',
                'content': system_prompt
            },
            {
                'role': 'user',
                'content': user_prompt
            }
        ],
        options={
            "temperature": 0.7,
            "top_p": 0.9,
            "num_predict": 4096,
            "repeat_penalty": 1.2,
            "presence_penalty": 0.6
        },
        think=False
    )

    content = response['message']['content'].strip()
    if content:
        # Ensure the response starts with the [DΞV7]: prefix
        if not content.startswith("[DΞV7]:"):
            # Handle case where the LLM might have output just "DΞV7:" or similar
            if content.startswith("DΞV7:"):
                content = content.replace("DΞV7:", "[DΞV7]:", 1)
            else:
                content = f"[DΞV7]: {content}"
        return content
    return "..."