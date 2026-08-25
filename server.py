import http.server
import socketserver
import urllib.request
import urllib.parse
import json
import ssl
import re
import os
import threading

PORT = 8000
OLLAMA_HOST = "http://localhost:11434"
MODEL = "swastik"
DOCS_DIR = os.path.dirname(os.path.abspath(__file__))

ssl_context = ssl._create_unverified_context()

RITP_KNOWLEDGE = """
RIT Polytechnic Lohegaon (Pune) Knowledge Base:
- Institute: Kasegaon Education Society's Rajarambapu Institute of Technology (Polytechnic) [RITP Pune].
- Location: S. No. 35/4, Vadgaon-Shinde Road, Lohegaon, Pune - 411047, Maharashtra (near MMIT).
- Society / Founder: Kasegaon Education Society (KES), founded under the vision of late Shri Rajarambapu Patil.
- Establishment: Established in 2009.
- Approvals & Affiliation: Approved by AICTE New Delhi, Directorate of Technical Education (DTE) Maharashtra, and affiliated with the Maharashtra State Board of Technical Education (MSBTE, Mumbai).
- Principal: Dr. Shashikant Pawar.
- Official Website: www.ritppune.com
- Diploma Engineering Courses Offered (3-Year MSBTE Diploma):
  1. Computer Engineering (CO)
  2. Artificial Intelligence and Machine Learning (AIML)
  3. Mechanical Engineering (ME)
  4. Civil Engineering (CE)
  5. Science & Humanities Department
- Campus Facilities: High-tech computer and engineering labs, Digital Library & reading rooms, Training & Placement (T&P) Cell, Virtual Labs (VLab), Girls' Hostel, Cafeteria, Transport/Bus facilities across Pune, sports grounds, and annual technical fests.
"""

def fetch_web_context(query):
    """Fetches real-time web context from DuckDuckGo and Wikipedia."""
    # Skip web search for coding or direct calculations
    code_keywords = ["write", "code", "function", "program", "script", "algorithm", "class", "def ", "calc", "solve", "math"]
    if any(k in query.lower() for k in code_keywords):
        return ""

    context_items = []
    
    # 1. DuckDuckGo Instant Answer API
    try:
        ddg_url = "https://api.duckduckgo.com/?q=" + urllib.parse.quote(query) + "&format=json&no_html=1&skip_disambig=1"
        req = urllib.request.Request(ddg_url, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"})
        with urllib.request.urlopen(req, timeout=3, context=ssl_context) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("AbstractText"):
                context_items.append(data["AbstractText"])
            elif data.get("RelatedTopics"):
                for topic in data["RelatedTopics"][:2]:
                    if isinstance(topic, dict) and "Text" in topic:
                        context_items.append(topic["Text"])
    except Exception as e:
        print(f"DuckDuckGo search error: {e}")

    # 2. Wikipedia Search API
    try:
        wiki_url = "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=" + urllib.parse.quote(query) + "&utf8=&format=json"
        req = urllib.request.Request(wiki_url, headers={"User-Agent": "SwastikAI/2.0 (Campus Robot)"})
        with urllib.request.urlopen(req, timeout=3, context=ssl_context) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            results = data.get("query", {}).get("search", [])[:2]
            for r in results:
                clean_snippet = re.sub(r"<[^>]+>", "", r.get("snippet", ""))
                if clean_snippet:
                    context_items.append(clean_snippet)
    except Exception as e:
        print(f"Wikipedia search error: {e}")

    return " ".join(context_items)[:1200]

def parse_swastik_response(raw_text, prompt):
    """
    Parses LLM output into structured data:
    - spoken_text: Short 1-2 sentence spoken line for speech synthesis
    - display_content: Full markdown/text to render in UI window
    - code: Extracted code if present
    - language: Programming language
    - has_code: True/False
    - title: Clean summary title for the task window
    """
    spoken_text = ""
    display_content = ""
    
    # Check for SPOKEN: and OUTPUT: tags
    spoken_match = re.search(r"SPOKEN:\s*(.*?)(?=\n\s*(?:OUTPUT:|DISPLAY:|```)|$)", raw_text, re.DOTALL | re.IGNORECASE)
    output_match = re.search(r"(?:OUTPUT:|DISPLAY:)\s*(.*)", raw_text, re.DOTALL | re.IGNORECASE)
    
    if spoken_match:
        spoken_text = spoken_match.group(1).strip()
    
    if output_match:
        display_content = output_match.group(1).strip()
    else:
        # If no OUTPUT tag, strip out the SPOKEN: line from the rest
        if spoken_match:
            display_content = raw_text.replace(spoken_match.group(0), "").strip()
        else:
            display_content = raw_text.strip()

    # Extract Code Blocks
    code_blocks = re.findall(r"```([a-zA-Z0-9_-]*)\s*\n(.*?)```", display_content or raw_text, re.DOTALL)
    primary_code = ""
    primary_lang = "text"
    has_code = False

    if code_blocks:
        has_code = True
        extracted_lang = code_blocks[0][0].lower().strip()
        primary_lang = extracted_lang if extracted_lang else "code"
        primary_code = code_blocks[0][1].strip()

    # If spoken text is empty or missing, derive a crisp 1-sentence spoken line
    if not spoken_text:
        if has_code and primary_lang not in ["", "code", "text"]:
            spoken_text = f"I've written the {primary_lang.capitalize()} code for you. It's displayed on your screen."
        else:
            # Take the first clean sentence
            clean_lines = [l for l in display_content.split("\n") if l.strip() and not l.strip().startswith("#") and not l.strip().startswith("```")]
            if clean_lines:
                first_line = clean_lines[0]
                first_sentence = re.split(r"[.!?]", first_line)[0]
                spoken_text = first_sentence.strip() + "."
            else:
                spoken_text = "Here is the answer you requested."

    # Clean spoken text of any markdown/formatting characters
    spoken_text = re.sub(r"[*_#`~\[\]]", "", spoken_text)
    spoken_text = re.sub(r"\s+", " ", spoken_text).strip()
    
    # If display_content is empty (e.g. raw_text was only spoken text), populate it
    if not display_content:
        display_content = raw_text.strip()

    # Generate a descriptive title
    clean_prompt = prompt.strip().capitalize()
    if len(clean_prompt) > 40:
        title = clean_prompt[:37] + "..."
    else:
        title = clean_prompt

    if has_code:
        title = f"💻 {primary_lang.upper()}: {title}"
    else:
        title = f"✨ Result: {title}"

    return {
        "reply": spoken_text,
        "display": display_content,
        "code": primary_code,
        "language": primary_lang,
        "has_code": has_code,
        "title": title
    }

def query_ollama(prompt, web_context=""):
    """Queries the local Swastik model in Ollama with web context & task instructions."""
    user_content = prompt
    if web_context:
        user_content = f"Live Web Info: {web_context}\n\nUser Request: {prompt}"

    system_prompt = (
        "You are Swastik, an ultra-smart, direct, and fast AI companion & coding assistant for "
        "Rajarambapu Institute of Technology (Polytechnic), Lohegaon, Pune (RITP Pune).\n\n"
        f"{RITP_KNOWLEDGE}\n\n"
        "CRITICAL INSTRUCTIONS:\n"
        "1. NEVER output unnecessary filler, introductions, or repetitive steps (do NOT say 'Sure! Here is the code:' or 'In this step we will...').\n"
        "2. Answer DIRECTLY with the final code, exact calculation, or solution.\n"
        "3. If code or a task is requested:\n"
        "   - Write complete, clean, working code inside ```<language> ... ``` markdown code blocks.\n"
        "   - Keep any accompanying explanation under 2 sentences.\n"
        "4. Output strictly in this format:\n"
        "SPOKEN: <One brief, natural sentence to be spoken out loud by robot voice (no markdown, no code syntax)>\n"
        "OUTPUT:\n"
        "<The full code in markdown block, direct answer, or structured markdown result>"
    )

    payload = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content}
        ],
        "stream": False
    }

    req = urllib.request.Request(
        f"{OLLAMA_HOST}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        res = json.loads(resp.read().decode("utf-8"))
        raw_reply = res.get("message", {}).get("content", "").strip()
        return parse_swastik_response(raw_reply, prompt)

class SwastikHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DOCS_DIR, **kwargs)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        if self.path == "/api/chat":
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length)
            try:
                data = json.loads(body.decode("utf-8"))
                prompt = data.get("prompt", "").strip()
                if not prompt:
                    raise ValueError("Empty prompt")

                print(f"\n[Swastik] 📥 User prompt: {prompt}")
                
                # Fetch live web context for general & technical questions
                web_context = fetch_web_context(prompt)
                if web_context:
                    print(f"[Swastik] 🌐 Web context found ({len(web_context)} chars)")

                # Query Ollama
                result = query_ollama(prompt, web_context)
                result["web_searched"] = bool(web_context)
                print(f"[Swastik] 🗣️ Voice: {result['reply']}")
                print(f"[Swastik] 💻 Code block present: {result['has_code']}")

                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(json.dumps(result).encode("utf-8"))

            except Exception as e:
                print(f"[Swastik] ❌ Error: {e}")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.end_headers()
                self.wfile.write(json.dumps({
                    "reply": f"Sorry, I encountered an error: {str(e)}",
                    "display": f"```\nError: {str(e)}\n```",
                    "has_code": False,
                    "error": str(e)
                }).encode("utf-8"))
        else:
            self.send_error(404, "Endpoint not found")

def run():
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), SwastikHandler) as httpd:
        print(f"🤖 Swastik 2.0 Server running at http://localhost:{PORT}")
        httpd.serve_forever()

if __name__ == "__main__":
    run()
