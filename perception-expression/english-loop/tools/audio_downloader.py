import asyncio
import edge_tts
import os

AUDIO_DIR = "audio_files"
SENTENCE_FILE = "sentences.txt"
VOICE = "en-GB-RyanNeural" 

os.makedirs(AUDIO_DIR, exist_ok=True)

async def generate_audio(sentence, output_file):
    """Generates audio for a single sentence."""
    try:
        communicate = edge_tts.Communicate(sentence, VOICE)
        await communicate.save(output_file)
        return True
    except Exception as e:
        print(f"\n[ERROR] Failed on '{sentence}': {e}")
        return False

async def main():
    if not os.path.exists(SENTENCE_FILE):
        print(f"Error: {SENTENCE_FILE} not found. Please run the sentence list downloader first.")
        return

    sentences_to_learn = []
    with open(SENTENCE_FILE, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                sentences_to_learn.append(line)
        
    total_sentences = len(sentences_to_learn)
    print(f"Starting processing of {total_sentences} sentences...\n")
    
    processed = 0
    skipped = 0
    
    for i, sentence in enumerate(sentences_to_learn, 1):
        safe_sentence = sentence.replace("/", "-").replace("\\", "-")
        output_file = os.path.join(AUDIO_DIR, f"{safe_sentence}.mp3")
        
        if os.path.exists(output_file):
            skipped += 1
        else:
            success = await generate_audio(sentence, output_file)
            if success:
                processed += 1
            await asyncio.sleep(0.15)
            
        if i % 100 == 0 or i == total_sentences:
            print(f"Progress: {i:5}/{total_sentences} | New: {processed:4} | Skipped: {skipped:4}")

    print(f"\nDone! Generated {processed} new files. Skipped {skipped} existing files.")
    print(f"Audio files are saved in the '{AUDIO_DIR}' folder.")

if __name__ == "__main__":
    asyncio.run(main())