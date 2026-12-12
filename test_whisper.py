"""Check that Whisper (via Groq) works and see what language it detects.

Usage:
  set GROQ_API_KEY=your-key          (Windows)   |   export GROQ_API_KEY=your-key   (Mac/Linux)
  python test_whisper.py my_voice.m4a            auto-detect the language
  python test_whisper.py my_voice.m4a ta         force a language (bn ta en)

Record a short clip on your phone (5-10 seconds) in each language and run it.
"""
import mimetypes
import os
import sys
import time

import server  # reuses the same transcribe code the app uses

if not server.GROQ_API_KEY:
    sys.exit("Set GROQ_API_KEY first (see the top of this file).")
if len(sys.argv) < 2:
    sys.exit(__doc__)

path = sys.argv[1]
lang = sys.argv[2] if len(sys.argv) > 2 else ""
ctype = mimetypes.guess_type(path)[0] or "audio/wav"
start = time.time()
with open(path, "rb") as f:
    result = server.groq_transcribe(f.read(), ctype, lang, server.PROMPTS.get(lang, ""))
secs = round(time.time() - start, 1)

print("File:    ", os.path.basename(path))
print("Language:", result["language"] or "(not returned)", "(forced)" if lang else "(detected)")
print("Text:    ", result["text"])
print("Time:    ", secs, "seconds (the Groq call only)")
