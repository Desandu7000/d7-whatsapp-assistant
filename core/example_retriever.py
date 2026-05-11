"""
Lightweight retrieval system for finding relevant conversational examples.
"""
import os
import json
import re

class ExampleRetriever:
    def __init__(self, dataset_path='processed/cleaned_examples.jsonl'):
        self.dataset_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), dataset_path)
        self.examples = []
        self.load_examples()

    def load_examples(self):
        """Loads the cleaned examples into memory."""
        if not os.path.exists(self.dataset_path):
            print(f"Warning: Dataset not found at {self.dataset_path}")
            return
            
        try:
            with open(self.dataset_path, 'r', encoding='utf-8') as f:
                for line in f:
                    if line.strip():
                        self.examples.append(json.loads(line))
        except Exception as e:
            print(f"Error loading examples: {e}")

    def _get_words(self, text):
        """Extracts lowercase words from text for simple tokenization."""
        return re.findall(r'\w+', text.lower())

    def _calculate_similarity(self, query_words, example_text):
        """Calculates a simple Jaccard-like similarity score based on word overlap."""
        example_words = set(self._get_words(example_text))
        if not example_words or not query_words:
            return 0
            
        intersection = query_words.intersection(example_words)
        return len(intersection) / (len(query_words) + len(example_words) - len(intersection))

    def retrieve(self, query, top_k=5):
        """
        Retrieves the most relevant examples based on keyword similarity.
        
        Args:
            query (str): The incoming message text.
            top_k (int): Number of examples to retrieve.
            
        Returns:
            list: List of relevant example dictionaries.
        """
        if not self.examples:
            return []
            
        query_words = set(self._get_words(query))
        if not query_words:
            return []
            
        # Score all examples
        scored_examples = []
        for ex in self.examples:
            # Check similarity against both romanized and sinhala text
            score_romanized = self._calculate_similarity(query_words, ex.get('romanized', ''))
            score_sinhala = self._calculate_similarity(query_words, ex.get('sinhala', ''))
            
            # Use the best match score
            best_score = max(score_romanized, score_sinhala)
            scored_examples.append((best_score, ex))
            
        # Sort by score descending
        scored_examples.sort(key=lambda x: x[0], reverse=True)
        
        # Return top_k examples that have at least some relevance (score > 0)
        return [ex for score, ex in scored_examples[:top_k] if score > 0]
