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
    print(f"\n{'='*50}")
    print(f"[LLM] Starting reply generation for: {chat_name}")
    print(f"{'='*50}")

    # Load the system prompt dynamically
    prompt_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'prompts', 'system_prompt.txt')
    print(f"[LLM] Loading system prompt from: {prompt_path}")
    try:
        with open(prompt_path, 'r', encoding='utf-8') as f:
            system_prompt = f.read()
        print(f"[LLM] ✓ System prompt loaded ({len(system_prompt)} chars)")
    except Exception as e:
        print(f"[LLM] ✗ Error loading system prompt: {e}")
        system_prompt = "You are DΞV7, D7's assistant. Reply naturally and briefly."

    # Load the creator note
    creator_note_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'prompts', 'creator_note.txt')
    print(f"[LLM] Loading creator note from: {creator_note_path}")
    try:
        with open(creator_note_path, 'r', encoding='utf-8') as f:
            creator_note = f.read()
            system_prompt += "\n\n" + creator_note
        print(f"[LLM] ✓ Creator note loaded ({len(creator_note)} chars)")
    except Exception as e:
        print(f"[LLM] ✗ Error loading creator note: {e}")

    # Load the Singlish dictionary
    singlish_dict_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'prompts', 'singlish_dictionary.txt')
    print(f"[LLM] Loading Singlish dictionary from: {singlish_dict_path}")
    try:
        with open(singlish_dict_path, 'r', encoding='utf-8') as f:
            singlish_dict = f.read()
            system_prompt += "\n\n--- SINGLISH CONTEXT ---\n" + singlish_dict
        print(f"[LLM] ✓ Singlish dictionary loaded ({len(singlish_dict)} chars)")
    except Exception as e:
        print(f"[LLM] ✗ Error loading Singlish dictionary: {e}")

    print(f"[LLM] Total system prompt size: {len(system_prompt)} chars")

    user_prompt = f"You are currently chatting with: {chat_name}\n\n"
    
    print(f"[LLM] Retrieving past memory for: {chat_name}")
    past_memory = get_memory(chat_name, lines=15)
    if past_memory:
        print(f"[LLM] ✓ Past memory found ({len(past_memory)} chars, last 15 lines)")
        user_prompt += f"--- Past Memory Context ---\n{past_memory}\n"
    else:
        print(f"[LLM] ✗ No past memory found for {chat_name} (fresh conversation)")

    user_prompt += f"--- Recent Conversation ---\n{history}\n\n"
    user_prompt += f"Now, respond naturally to {chat_name}'s last message as DΞV7. Use ONLY English or Singlish, never Sinhala."

    print(f"[LLM] User prompt size: {len(user_prompt)} chars")
    print(f"[LLM] Sending request to model: {LLM_MODEL}")
    print(f"[LLM] Model options: temp=0.7 | top_p=0.9 | repeat_penalty=1.2 | presence_penalty=0.6")
    print(f"[LLM] Waiting for model response...")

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
    print(f"[LLM] ✓ Response received ({len(content)} chars)")

    if content:
        # Ensure the response starts with the [DΞV7]: prefix
        if not content.startswith("[DΞV7]:"):
            if content.startswith("DΞV7:"):
                content = content.replace("DΞV7:", "[DΞV7]:", 1)
                print(f"[LLM] Prefix corrected: DΞV7: -> [DΞV7]:")
            else:
                content = f"[DΞV7]: {content}"
                print(f"[LLM] Prefix injected: [DΞV7]:")
        else:
            print(f"[LLM] ✓ Prefix already correct")
        print(f"[LLM] Final reply ready.")
        print(f"{'='*50}\n")
        return content
    print(f"[LLM] ✗ Empty response from model. Returning fallback.")
    print(f"{'='*50}\n")
    return "..."