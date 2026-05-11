import os
import json
import re
import codecs

def clean_whitespace(text):
    return re.sub(r'\s+', ' ', text).strip()

def is_spam_or_garbage(text):
    if not text:
        return True
    if len(text) > 200:
        return True
    if len(set(text)) < 3 and len(text) > 5:
        return True
    if re.search(r'(.)\1{4,}', text):
        return True
    if re.search(r'http[s]?://\S+', text):
        return True
    # simple toxicity/spam filter based on simple rules
    toxic_words = ["huththa", "kari", "ponnaya", "wesa", "pakaya", "paka", "hukanna"]
    if any(word in text.lower() for word in toxic_words):
        return True
    return False

def try_read_file(filepath):
    encodings = ['utf-8', 'utf-16', 'utf-16le', 'utf-8-sig', 'cp1252']
    for enc in encodings:
        try:
            with codecs.open(filepath, 'r', encoding=enc) as f:
                content = f.read()
                return content
        except Exception:
            pass
    return ""

def process_dataset1():
    os.makedirs('processed', exist_ok=True)
    filepath = 'datasets/test1.txt'
    if not os.path.exists(filepath):
        print(f"File not found: {filepath}")
        return
        
    content = try_read_file(filepath)
    lines = content.splitlines()
    
    seen = set()
    output_lines = []
    
    for line in lines:
        line = clean_whitespace(line)
        if not line:
            continue
        parts = line.split(',')
        if len(parts) >= 2:
            sinhala = clean_whitespace(parts[0])
            romanized = clean_whitespace(parts[1])
            if not sinhala or not romanized:
                continue
            key = f"{sinhala}|{romanized}"
            if key not in seen:
                seen.add(key)
                output_lines.append(json.dumps({"sinhala": sinhala, "romanized": romanized}, ensure_ascii=False))
                
    with open('processed/transliteration.jsonl', 'w', encoding='utf-8') as f:
        f.write('\n'.join(output_lines) + '\n')
    print(f"Processed dataset 1: {len(output_lines)} items")

def process_dataset2():
    os.makedirs('processed', exist_ok=True)
    filepath = 'datasets/Romanized Sinhala- sinhala cleaned data.txt'
    if not os.path.exists(filepath):
        print(f"File not found: {filepath}")
        return
        
    content = try_read_file(filepath)
    lines = content.splitlines()
    
    seen = set()
    output_lines = []
    cleaned_examples = []
    
    for line in lines:
        line = clean_whitespace(line)
        if not line:
            continue
            
        parts = line.split(',')
        if len(parts) >= 2:
            romanized = clean_whitespace(parts[0])
            sinhala = clean_whitespace(parts[1])
            if not sinhala or not romanized:
                continue
            key = f"{romanized}|{sinhala}"
            if key not in seen:
                seen.add(key)
                record = {"romanized": romanized, "sinhala": sinhala}
                output_lines.append(json.dumps(record, ensure_ascii=False))
                
                # Check if it's a high quality conversational example
                if not is_spam_or_garbage(romanized) and not is_spam_or_garbage(sinhala):
                    cleaned_examples.append(json.dumps(record, ensure_ascii=False))
                
    with open('processed/conversational.jsonl', 'w', encoding='utf-8') as f:
        f.write('\n'.join(output_lines) + '\n')
    print(f"Processed dataset 2: {len(output_lines)} items")
    
    with open('processed/cleaned_examples.jsonl', 'w', encoding='utf-8') as f:
        f.write('\n'.join(cleaned_examples) + '\n')
    print(f"Created cleaned examples: {len(cleaned_examples)} items")

if __name__ == "__main__":
    print("Starting dataset processing...")
    process_dataset1()
    process_dataset2()
    print("Dataset processing complete.")
