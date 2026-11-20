# Simplibot — Local WhatsApp AI & Smart Home Assistant

Self-hosted WhatsApp assistant running on Termux + Node.js (`@whiskeysockets/baileys`) + Ollama (`gemma4:e2b`), featuring:
- **Natural AI Chat & Web Search**: Local Gemma 4 E2B reasoning with optional Tavily live web search and `🤖` bot reply prefixing.
- **Explicit WhatsApp History Search**: Indexed local message search gated behind `/wa` and `/search`.
- **Voice & Vision**: Offline voice note transcription (`whisper.cpp`) and image extraction via Gemma 4.
- **Document RAG & Folders**: Local `.pdf`, `.txt`, `.csv`, `.md`, and `.json` storage and querying (`/folder`, `/docs`, `/doc`).
- **Smart TV Control (`tv_cmd.py`)**: Android TV Remote v2 (`androidtvremote2`) + Wake-on-LAN integration (`/tv`, `/vol`, `/mute`, `/home`) with automatic subnet IP discovery.
- **Automation & Auto-Reply**: Scheduled workflows (`workflows.json`), DM away/AI auto-reply with number exclusions, and call auto-reply.

## Setup
1. Install Node.js dependencies (`npm install`) and Python dependency (`pip install androidtvremote2`).
2. Pair your Android TV once to generate `cert.pem` and `key.pem` in `$HOME`.
3. Start Ollama (`ollama serve` with `gemma4:e2b`) and run `node bridge.js`.
