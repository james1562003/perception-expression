import csv
import os
import urllib.request

WORD_LIST_URL = "https://raw.githubusercontent.com/orgtre/top-open-subtitles-sentences/main/bld/top_sentences/en_top_sentences.csv"
CACHE_FILE = "en_top_sentences.csv"
SENTENCE_FILE = "sentences.txt"
LIMIT = 10000 

def main():
    """Downloads and reads the sentence list, then saves to a .txt file."""
    if not os.path.exists(CACHE_FILE):
        print(f"Downloading sentence list from:\n{WORD_LIST_URL}\n...")
        urllib.request.urlretrieve(WORD_LIST_URL, CACHE_FILE)
        print("Download complete.\n")
    
    sentences = []
    with open(CACHE_FILE, "r", encoding="utf-8") as f:
        reader = csv.reader(f)
        next(reader, None)
        for row in reader:
            if row and row[0].strip():
                sentences.append(row[0].strip())
                
    if LIMIT and LIMIT < len(sentences):
        print(f"TEST MODE: Limiting to the first {LIMIT} sentences.")
        sentences = sentences[:LIMIT]
        
    with open(SENTENCE_FILE, "w", encoding="utf-8") as f:
        for sentence in sentences:
            f.write(sentence + "\n")
            
    print(f"Saved {len(sentences)} sentences to {SENTENCE_FILE}")

if __name__ == "__main__":
    main()