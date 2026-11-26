# Simplibot — Termux Multi-Provider AI & WhatsApp Bridge

A lightweight Node.js bridge running on Android (Termux) that connects WhatsApp and a secure HTTP API to a prioritized multi-provider LLM fallback chain, local offline Ollama models, web search, and smart TV controls.

## Features
- **Multi-Provider Fallback Chain:** Automatic failover across Groq, OpenRouter (`:free` auto-discovery), NVIDIA NIM, Google Gemini (native `generateContent` API), and local offline Ollama (`Gemma 4`).
- **Dynamic Provider & Quota Management:** Runtime configuration via `providers.json` with live token/quota tracking and endpoint testing.
- **Local HTTP API & Tunnel Sync:** Exposes secure endpoints for remote control via dynamic Cloudflare Tunnel URLs.
- **Smart Device & Utility Integration:** Built-in support for web search (Tavily / DuckDuckGo) and Android TV commands over local Wi-Fi (`tv_cmd.py`, `pair_tv.py`).

## Setup (Termux)
1. Install dependencies: `npm install`
2. Configure environment variables in `.env` (`SIMPLIBOT_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `GEMINI_API_KEY`, `OLLAMA_URL`).
3. Start the bridge: `nohup node bridge.js > bridge.log 2>&1 &`
