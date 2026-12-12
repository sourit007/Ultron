# ULTRON · Scheme Helper

**ULTRON** is a mobile-friendly, voice-first AI assistant that helps users understand Indian government welfare schemes in **Hindi, Tamil, and English**. It supports voice input, spoken answers, a hands-free **Host mode**, language-to-language translation, user authentication, and chat history management.

Built by **Team JSON DERULO** for *Track 03, PS 03: Regional Language AI for Essential Public Information*.

---

## Key Features

- **Authentication (Supabase Auth):** Email & password Sign In / Sign Up powered by Supabase (`src/supabaseClient.js`), plus a **Continue as guest** option.
- **Multilingual Support:** Chat and translate across **Hindi (`hi`)**, **Tamil (`ta`)**, and **English (`en`)**.
- **Voice Input & Auto-Detection:**
  - Server-side speech-to-text via **Groq Whisper (`whisper-large-v3`)** with automatic silence detection (`AudioContext` + `MediaRecorder`).
  - Automatic fallback to the browser's Web Speech API (`SpeechRecognition`) in Chrome/Edge when Groq STT is not configured.
- **Spoken Answers & Host Mode:** Reads answers aloud using `SpeechSynthesis` and supports a continuous listen-answer-speak **Host mode**.
- **Translate Tab:** Dedicated speech/text translation between Hindi, Tamil, and English with swap, listen, and copy controls.
- **Chat Management:** Suggested scheme cards (`PM-KISAN`, `Ayushman Bharat`, `Ujjwala Yojana`, `Sukanya Samriddhi`), starred/saved chats, and a History panel with per-chat delete and clear-all dustbin controls.

---

## Model & Fine-Tuning

- **Fine-Tuning:** Used **Adaption Labs (AdaptionLab)** for fine-tuning the model on Indian government welfare scheme Q&A data.
- **Dataset:** Located in `data/` (`train.jsonl` and `test.jsonl`), covering central government welfare schemes.
- **Retrieval-Augmented Generation (RAG):** `server.py` indexes the dataset using character 3-gram similarity and grounds LLM responses in the retrieved scheme facts.

---

## Technology Stack

### Frontend
- **Core:** HTML5, CSS3, Vanilla ES6+ JavaScript (ES Modules)
- **Authentication:** `@supabase/supabase-js` v2 (via ESM import map in `index.html` and `src/supabaseClient.js`)
- **Voice & Audio:** Web Audio API (`AudioContext`), `MediaRecorder` API, Web Speech API (`SpeechRecognition` & `SpeechSynthesis`)
- **Fonts:** Bundled `Nunito` (`vendor/fonts/`) + Google Fonts (`Noto Sans Devanagari`, `Noto Sans Tamil`)
- **State Persistence:** Browser `localStorage` for user session preferences, saved chats, and chat history

### Backend
- **Server:** Python 3 (`http.server.ThreadingHTTPServer` & `SimpleHTTPRequestHandler` in `server.py`)
- **LLM & Translation:** Groq Chat Completions API (`llama-3.3-70b-versatile`, configurable via `GROQ_LLM_MODEL`)
- **Speech-to-Text:** Groq Audio Transcriptions API (`whisper-large-v3`, configurable via `GROQ_STT_MODEL`)
- **Custom Model / Translation Proxy:** Optional `MODEL_URL` (for serving the Adaption Labs fine-tuned model) and `TRANSLATE_URL` forwarding
- **Security:** Server-side `.env` loading so `GROQ_API_KEY` stays strictly on the backend and is never exposed to the browser or pushed to GitHub

---

## Project Structure

```text
scheme-helper/
├── index.html              # App UI, login/signup form, ESM import map
├── styles.css              # Responsive tri-color & blue glassmorphic theme
├── app.js                  # Frontend logic (auth, chat, voice, translate, history)
├── src/
│   └── supabaseClient.js   # Supabase client configuration
├── server.py               # Python HTTP server, RAG retrieval, Groq API proxy
├── data/
│   ├── train.jsonl         # Scheme Q&A training split
│   └── test.jsonl          # Scheme Q&A test split (also used in demo mode)
├── vendor/fonts/           # Offline Nunito font
├── test_whisper.py         # CLI helper to test Groq Whisper transcription
├── .env.example            # Template for environment variables
├── start.bat               # Windows launcher
└── start.sh                # macOS/Linux launcher
```

---

## Getting Started

### 1. Configure Environment Variables
Copy `.env.example` to `.env` (in the same folder as `server.py`) and add your Groq API key:
```env
GROQ_API_KEY=your_groq_api_key_here
```
> **Note:** `.env` is listed in `.gitignore`, so your key is never committed to GitHub.

Optional environment variables:
- `PORT`: Server port (default: `8000`)
- `MODEL_URL`: Custom model endpoint taking `{"question": "...", "lang": "..."}` and returning `{"answer": "..."}`
- `TRANSLATE_URL`: Custom translation endpoint taking `{"text": "...", "from": "...", "to": "..."}` and returning `{"translation": "..."}`
- `GROQ_LLM_MODEL`: Override chat model (default: `llama-3.3-70b-versatile`)
- `GROQ_STT_MODEL`: Override Whisper model (default: `whisper-large-v3`)

### 2. Run Locally
- **Windows:** Double-click `start.bat` or run:
  ```bash
  python server.py
  ```
- **macOS / Linux:** Run `./start.sh` or:
  ```bash
  python3 server.py
  ```
The app opens automatically at `http://localhost:8000`. Use Chrome or Edge for full voice support.

---

## Disclaimer

Answers provided by ULTRON are for general informational purposes only and do not constitute official government decisions. Always confirm scheme details on the official portal ([myscheme.gov.in](https://www.myscheme.gov.in)) or at your nearest Common Service Centre (CSC).
