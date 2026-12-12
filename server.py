"""Scheme Helper server.

Serves the app and (optionally) forwards requests to your trained model and
translation service, so the browser never needs their addresses or keys.

Run:  python server.py        then open  http://localhost:8000

Optional environment variables:
  PORT           port to use (default 8000)
  MODEL_URL      endpoint taking {"question","lang"} and returning {"answer"}
  TRANSLATE_URL  endpoint taking {"text","from","to"} and returning {"translation"}
  GROQ_API_KEY   turns on Whisper speech recognition through Groq (key stays on the server)
  GROQ_STT_MODEL Whisper model (default whisper-large-v3; whisper-large-v3-turbo is faster but less accurate)
  GROQ_LLM_MODEL chat model for answers and translation (default llama-3.3-70b-versatile; if Groq retires it, the server picks another automatically)

With GROQ_API_KEY set and data/*.jsonl present, answers come from an LLM that is given
the most relevant scheme facts from the dataset (retrieval-augmented), and the Translate
tab uses the same LLM. This does not need any trained model.
"""
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))


def _load_env():
    """Optional: put GROQ_API_KEY=... in a file named .env next to server.py (it is git-ignored)."""
    p = os.path.join(ROOT, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8-sig"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


_load_env()
PORT = int(os.environ.get("PORT", "8000"))
MODEL_URL = os.environ.get("MODEL_URL", "")
TRANSLATE_URL = os.environ.get("TRANSLATE_URL", "")
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "").strip().strip('"').strip("'")  # cmd users often paste quotes by mistake
GROQ_MODEL = os.environ.get("GROQ_STT_MODEL", "whisper-large-v3")  # more accurate than turbo for Bengali and Tamil
GROQ_STT_URL = os.environ.get("GROQ_STT_URL", "https://api.groq.com/openai/v1/audio/transcriptions")
MAX_AUDIO = 25 * 1024 * 1024  # Groq free tier file limit
LLM_MODEL = os.environ.get("GROQ_LLM_MODEL", "llama-3.3-70b-versatile")
GROQ_CHAT_URL = os.environ.get("GROQ_CHAT_URL", "https://api.groq.com/openai/v1/chat/completions")
LANG_NAMES = {"hi": "Hindi", "ta": "Tamil", "en": "English"}


def _grams(text):
    t = " ".join(str(text).lower().split())
    return {t[i:i + 3] for i in range(max(len(t) - 2, 0))}


def _norm_lang(v):
    v = str(v or "en").strip().lower()
    return {"hindi": "hi", "tamil": "ta", "english": "en"}.get(v, v[:2] if len(v) > 2 else v)


def _read_rows(path):
    """Read .jsonl (one object per line) or .json (a list) leniently."""
    with open(path, encoding="utf-8-sig") as f:
        text = f.read().strip()
    if not text:
        return []
    if text[0] == "[":
        try:
            return [x for x in json.loads(text) if isinstance(x, dict)]
        except ValueError:
            return []
    out = []
    for line in text.splitlines():
        line = line.strip()
        if line:
            try:
                o = json.loads(line)
                if isinstance(o, dict):
                    out.append(o)
            except ValueError:
                pass
    return out


def load_kb():
    """Loads every .jsonl / .json file in data/ (any file name). Needs question + answer fields."""
    rows, seen, files = [], set(), []
    d = os.path.join(ROOT, "data")
    for name in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        if not name.lower().endswith((".jsonl", ".json")):
            continue
        try:
            got = _read_rows(os.path.join(d, name))
        except OSError:
            continue
        files.append(f"{name} ({len(got)})")
        for i, r in enumerate(got):
            q, a = r.get("question") or r.get("prompt"), r.get("answer") or r.get("completion")
            if not q or not a:
                continue
            r["question"], r["answer"] = str(q), str(a)
            r["lang"] = _norm_lang(r.get("lang"))
            r.setdefault("question_id", f"{name}-{i}")
            r["scheme"] = str(r.get("scheme") or "")
            r["context"] = str(r.get("context") or "")
            key = (r["question_id"], r["lang"])
            if key in seen:
                continue
            seen.add(key)
            r["_g"] = _grams(r["question"] + " " + r["context"] + " " + r["scheme"])
            rows.append(r)
    load_kb.files = files
    return rows


KB = load_kb()
EN_BY_ID = {r.get("question_id"): r for r in KB if r.get("lang") == "en"}


def retrieve(question, lang, k=5):
    """Most relevant dataset rows, returned as clean English fact lines."""
    pool = [r for r in KB if r.get("lang") == lang] or KB
    g = _grams(question)
    ql = question.lower()

    def score(r):
        sc = len(g & r["_g"])
        for w in {w for w in r.get("scheme", "").lower().replace("(", " ").replace(")", " ").split() if len(w) > 3}:
            if w in ql:
                sc += 12  # the user named the scheme
        return sc

    scored = sorted(pool, key=score, reverse=True)[:k]
    facts = []
    for r in scored:
        e = EN_BY_ID.get(r.get("question_id"), r)
        facts.append(f"[{e.get('scheme','')}] {e.get('context','')} Q: {e.get('question','')} A: {e.get('answer','')}")
    return facts


PREFER = ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "moonshotai/kimi-k2", "openai/gpt-oss-20b",
          "qwen", "llama-3.1-8b-instant", "llama"]
BAD = ("whisper", "guard", "tts", "orpheus", "playai", "compound", "embed", "safeguard", "allam")
CUR = {"model": LLM_MODEL, "tried": set()}


def list_models():
    req = urllib.request.Request(GROQ_CHAT_URL.rsplit("/chat/", 1)[0] + "/models", headers={
        "Authorization": "Bearer " + GROQ_API_KEY, "User-Agent": "scheme-helper/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return [m["id"] for m in json.loads(r.read()).get("data", [])]


def pick_model():
    """Groq retires models from time to time, so choose one that exists for this key right now."""
    try:
        avail = [m for m in list_models() if not any(b in m.lower() for b in BAD) and m not in CUR["tried"]]
    except Exception:
        return None
    for p in PREFER:
        for m in avail:
            if m == p or (p != "llama" and m.startswith(p)) or (p == "llama" and p in m):
                return m
    return avail[0] if avail else None


def groq_chat(messages, temperature=0.2, max_tokens=1500):
    for _ in range(4):
        model = CUR["model"]
        payload = {"model": model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens}
        if "gpt-oss" in model:
            payload["reasoning_effort"] = "low"
        req = urllib.request.Request(GROQ_CHAT_URL, json.dumps(payload).encode(), {
            "Authorization": "Bearer " + GROQ_API_KEY,
            "Content-Type": "application/json",
            "User-Agent": "scheme-helper/1.0",
        })
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                j = json.loads(r.read())
        except urllib.error.HTTPError as e:
            body_txt = e.read().decode(errors="replace")[:300]
            if e.code == 401:
                raise RuntimeError("Groq rejected the API key (401). Check GROQ_API_KEY: no quotes, no spaces, key not deleted.")
            if e.code == 429:
                raise RuntimeError("Groq rate limit reached (429). Wait a minute and try again.")
            if e.code in (400, 404) and any(w in body_txt for w in ("model_not_found", "decommissioned", "does not exist")):
                CUR["tried"].add(model)
                nxt = pick_model()
                if nxt:
                    print(f"Model {model} is not available, switching to {nxt}")
                    CUR["model"] = nxt
                    continue
            raise RuntimeError(f"Groq error {e.code}: {body_txt}")
        except urllib.error.URLError as e:
            raise RuntimeError(f"Cannot reach Groq (check internet): {e.reason}")
        text = j["choices"][0]["message"].get("content") or ""
        text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
        if not text:
            raise RuntimeError("The model returned an empty answer. Try again.")
        return text
    raise RuntimeError("No Groq chat model is available for this key. Open console.groq.com/docs/models and set GROQ_LLM_MODEL.")


def _tr(text, src, dst):
    a, b = LANG_NAMES.get(src, src), LANG_NAMES.get(dst, dst)
    return groq_chat([{"role": "system", "content": f"Translate from {a} to {b}. Output only the translation. Keep scheme names and numbers exact."},
                      {"role": "user", "content": text}], temperature=0.1)


def llm_answer(question, lang):
    """Bengali/Tamil question -> English -> answer from English facts -> back to the user's language."""
    q_en = question if lang == "en" else _tr(question, lang, "en")
    facts = "\n".join(retrieve(q_en, "en")) if KB else ""
    if not KB:
        system = (
            "You help people understand Indian government welfare schemes. Reply in English, in short, simple words. "
            "No dataset is loaded, so answer only what you are confident about, never invent amounts or dates, "
            "and tell the user to confirm on the official portal (myscheme.gov.in) or at the nearest CSC."
        )
        a_en = groq_chat([{"role": "system", "content": system}, {"role": "user", "content": q_en}])
        answer = a_en if lang == "en" else _tr(a_en, "en", lang)
        src = f"AI answer ({CUR['model']} on Groq), general knowledge: no dataset loaded"
        if lang != "en":
            src += f". Question understood as: {q_en}"
        return {"answer": answer, "src": src, "question_en": q_en, "answer_en": a_en}
    system = (
        "You help people understand Indian government welfare schemes. "
        "Use ONLY the facts provided. Do not invent amounts, dates or eligibility rules. "
        "Reply in English, in short, simple words a village resident can follow. "
        "Keep scheme names and numbers exact. If the facts do not cover the question, say you "
        "are not sure and suggest checking the official scheme portal or the nearest CSC."
    )
    a_en = groq_chat([{"role": "system", "content": system},
                      {"role": "user", "content": f"Facts:\n{facts}\n\nQuestion: {q_en}"}])
    answer = a_en if lang == "en" else _tr(a_en, "en", lang)
    src = f"AI answer ({CUR['model']} on Groq), grounded in our scheme dataset"
    if lang != "en":
        src += f". Question understood as: {q_en}"
    return {"answer": answer, "src": src, "question_en": q_en, "answer_en": a_en}


def llm_translate(text, src, dst):
    return {"translation": _tr(text, src, dst)}


def forward(url, payload):
    req = urllib.request.Request(
        url, json.dumps(payload).encode(), {"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


PROMPTS = {  # a short sentence in the target script nudges Whisper to write in that script
    "ta": "இது தமிழில் ஒரு கேள்வி.",
    "hi": "यह हिंदी में एक सवाल है।",
    "en": "",
}
ALLOWED = {"hindi": "hi", "tamil": "ta", "english": "en"}


def groq_transcribe(audio, ctype, lang, prompt=""):
    """Send audio to Groq Whisper; returns {"text", "language"}."""
    boundary = "----sh" + uuid.uuid4().hex

    def part(name, val):
        return (f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{val}\r\n').encode()

    ext = next((e for k, e in (("webm", "webm"), ("ogg", "ogg"), ("mp4", "mp4"), ("mpeg", "mp3")) if k in ctype), "wav")
    body = part("model", GROQ_MODEL) + part("response_format", "verbose_json")
    if lang:
        body += part("language", lang)
    if prompt:
        body += part("prompt", prompt)
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.{ext}"\r\n'
             f"Content-Type: {ctype}\r\n\r\n").encode() + audio + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(GROQ_STT_URL, body, {
        "Authorization": "Bearer " + GROQ_API_KEY,
        "Content-Type": "multipart/form-data; boundary=" + boundary,
        "User-Agent": "scheme-helper/1.0",
    })
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            j = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Groq error {e.code}: {e.read().decode(errors='replace')[:200]}")
    return {"text": (j.get("text") or "").strip(), "language": (j.get("language") or "").lower()}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".woff2": "font/woff2",
        ".jsonl": "application/x-ndjson",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0] == "/api/config":
            return self._json(200, {"model": bool(MODEL_URL or GROQ_API_KEY), "kb": len(KB), "files": getattr(load_kb, "files", []), "llm": CUR["model"] if GROQ_API_KEY else "", "translate": bool(TRANSLATE_URL or GROQ_API_KEY), "stt": bool(GROQ_API_KEY)})
        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/transcribe":
            if not GROQ_API_KEY:
                return self._json(404, {"error": "not connected"})
            try:
                size = int(self.headers.get("Content-Length", 0))
                if size <= 0 or size > MAX_AUDIO:
                    return self._json(413, {"error": "audio missing or too large"})
                audio = self.rfile.read(size)
                ctype = (self.headers.get("Content-Type") or "audio/webm").split(";")[0]
                q = urllib.parse.parse_qs(parsed.query)
                t0 = time.time()
                lang = q.get("lang", [""])[0]   # forced language
                hint = q.get("hint", [""])[0]   # language picked in the menu, used as a fallback
                if lang:
                    res = groq_transcribe(audio, ctype, lang, PROMPTS.get(lang, ""))
                    res["secs"] = round(time.time() - t0, 1)
                    return self._json(200, res)
                res = groq_transcribe(audio, ctype, "")
                if res["language"] not in ALLOWED and hint in PROMPTS:
                    seen = res["language"] or "unknown"
                    res = groq_transcribe(audio, ctype, hint, PROMPTS[hint])
                    res["note"] = f"detected {seen}, so used the menu language"
                res["secs"] = round(time.time() - t0, 1)
                return self._json(200, res)
            except Exception as e:
                return self._json(502, {"error": str(e)})
        if GROQ_API_KEY and parsed.path in ("/api/ask", "/api/translate") and not (
            MODEL_URL if parsed.path == "/api/ask" else TRANSLATE_URL
        ):
            try:
                size = int(self.headers.get("Content-Length", 0))
                p = json.loads(self.rfile.read(size) or b"{}")
                if parsed.path == "/api/ask":
                    return self._json(200, llm_answer(p.get("question", ""), p.get("lang", "en")))
                return self._json(200, llm_translate(p.get("text", ""), p.get("from", "en"), p.get("to", "en")))
            except Exception as e:
                return self._json(502, {"error": str(e)})
        routes = {"/api/ask": MODEL_URL, "/api/translate": TRANSLATE_URL}
        target = routes.get(self.path.split("?")[0])
        if not target:
            return self._json(404, {"error": "not connected"})
        try:
            size = int(self.headers.get("Content-Length", 0))
            payload = json.loads(self.rfile.read(size) or b"{}")
            return self._json(200, forward(target, payload))
        except Exception as e:  # keep the app alive if the service is down
            return self._json(502, {"error": str(e)})

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    CLOUD = bool(os.environ.get("RENDER") or os.environ.get("RAILWAY_ENVIRONMENT") or os.environ.get("DYNO") or os.environ.get("K_SERVICE"))
    HOST = "0.0.0.0" if CLOUD or os.environ.get("HOST") else "127.0.0.1"
    url = f"http://localhost:{PORT}"
    print(f"Scheme Helper running on {HOST}:{PORT}  (Ctrl+C to stop)")
    if GROQ_API_KEY:
        try:
            if CUR["model"] not in list_models():
                CUR["tried"].add(CUR["model"])
                CUR["model"] = pick_model() or CUR["model"]
        except Exception as e:
            print("Could not list Groq models:", e)
    print("Dataset:", ", ".join(load_kb.files) or "NONE FOUND: put train.jsonl / test.jsonl in the data folder", f"-> {len(KB)} usable rows")
    print("Answers:", MODEL_URL or (f"{CUR['model']} on Groq" + (f" + {len(KB)} dataset rows" if KB else " (no dataset, general knowledge)") if GROQ_API_KEY else "demo mode (dataset lookup only; set GROQ_API_KEY for AI answers)"))
    print("Translate:", TRANSLATE_URL or (f"{CUR['model']} on Groq" if GROQ_API_KEY else "not connected"))
    print("Whisper (Groq):", GROQ_MODEL if GROQ_API_KEY else "not connected (browser voice only)")
    if not CLOUD:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")
