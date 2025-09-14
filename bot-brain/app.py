import os
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
import httpx

# Load environment variables from .env
load_dotenv()
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-5-mini")

# FastAPI app instance
app = FastAPI()

@app.get("/")
async def health():
    """
    Health check endpoint to confirm service is running.
    """
    return {"ok": True, "service": "bot-brain", "model": OPENAI_MODEL}

async def ask_openai(prompt: str) -> str:
    import httpx

    sys_text = (
       "You are a WhatsApp group assistant. "
        "Always reply in a concise way — no more than 5 sentences or 5 bullet points. "
        "Avoid long explanations unless the user asks for details. "
        "Use bullet points for lists. "
        "Do NOT write long paragraphs."
    )

    url = "https://api.openai.com/v1/responses"
    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json"
    }
    body = {
        "model": OPENAI_MODEL,
        "input": f"{sys_text}\n\nUser: {prompt}"
    }

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(url, headers=headers, json=body)
            r.raise_for_status()
            data = r.json()

        print("RAW OpenAI response:", data)  # debug log

        # First try the easy field
        if data.get("output_text"):
            return data["output_text"].strip()

        # Otherwise, dig into output array
        if "output" in data:
            for item in data["output"]:
                if item.get("type") == "message":
                    for c in item.get("content", []):
                        if c.get("type") == "output_text" and c.get("text"):
                            return c["text"].strip()

        return "I couldn't generate a reply."

    except httpx.HTTPStatusError as e:
        print("Responses HTTP error:", e.response.status_code if e.response else "?")
        print(e.response.text if e.response else "(no body)")
        return "OpenAI error. Please try again."
    except Exception as e:
        print("Responses request failed:", repr(e))
        return "OpenAI request failed."

@app.post("/incoming")
async def incoming(req: Request):
    """
    Endpoint for WA-Bridge to send incoming WhatsApp messages.
    Expects a JSON payload with a 'text' key.
    """
    payload = await req.json()
    text = (payload.get("text") or "").strip()

    if not text:
        return JSONResponse({"reply": "Ask me something after !bot."})

    try:
        reply = await ask_openai(text)
    except Exception as e:
        print("OpenAI error:", e)
        reply = "I couldn’t reach the AI. Try again in a moment."

    return JSONResponse({"reply": reply})
