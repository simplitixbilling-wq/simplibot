# Simplibot

Self-hosted WhatsApp AI & Android TV assistant on Termux (`@whiskeysockets/baileys` + Ollama `gemma4:e2b` + `androidtvremote2`).

## Install
```bash
pkg update -y && pkg install -y git
git clone [https://github.com/simplitixbilling-wq/simplibot.git](https://github.com/simplitixbilling-wq/simplibot.git)
cd simplibot && chmod +x install.sh && ./install.sh
```

## Setup
1. Start Ollama & pull model: `pkg install -y ollama && ollama serve & ollama pull gemma4:e2b`
2. (Optional) Pair TV: `python3 pair_tv.py && cp cert.pem key.pem tv_cmd.py "$HOME/"`
3. (Optional) Set Tavily key: `export TAVILY_API_KEY="tvly-..."`
4. Run bot: `node bridge.js` and scan QR in WhatsApp -> Linked Devices.

## Commands
- `<any text>`: Chat with Gemma 4 (`🤖` prefix)
- `/web <query>`: Live web search + AI
- `/local <prompt>`: Pure offline LLM
- `/wa <keyword>`: Search local WhatsApp history
- `/tv on|off`, `/vol up|down [steps]`, `/mute`, `/home`: Control Android TV
- `/docs`, `/doc <question>`: Query local files in `~/simplibot/docs`
- `/autoreply on|off`, `/callreply on|off`: Toggle DM/call auto-reply
