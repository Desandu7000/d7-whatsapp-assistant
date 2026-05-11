"""
Large Language Model (LLM) integration module using Ollama.
"""
import os
from ollama import chat
from config.settings import LLM_MODEL
from core.example_retriever import ExampleRetriever

# Instantiate the retriever globally so it only loads the dataset once
retriever = ExampleRetriever()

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

    # Extract the last message from history to find relevant examples
    last_message = ""
    lines = history.strip().split('\n')
    if lines:
        last_line = lines[-1]
        if ":" in last_line:
            last_message = last_line.split(":", 1)[1].strip()
        else:
            last_message = last_line

    # Retrieve relevant examples
    examples = retriever.retrieve(last_message, top_k=5)
    
    examples_context = ""
    if examples:
        examples_context = "Here are some relevant conversational examples (for reference on style and tone):\n"
        for ex in examples:
            examples_context += f"- Example: {ex['romanized']} -> {ex['sinhala']}\n"

    user_prompt = f"You are currently chatting with: {chat_name}\n\nRecent Conversation:\n{history}\n\n"
    if examples_context:
        user_prompt += f"{examples_context}\n"
        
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
            "num_predict": 1024
        },
        think=False
    )

    content = response['message']['content'].strip()
    return content if content else "..."