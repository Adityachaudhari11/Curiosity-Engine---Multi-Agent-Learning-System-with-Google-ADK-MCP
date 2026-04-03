import whisper

# Load model (choose: tiny, base, small, medium, large)
model = whisper.load_model("base")

# Transcribe audio file
result = model.transcribe("audio.wav")

# Print detected language
print("Detected Language:", result["language"])

# Print text
print("Transcription:", result["text"])

