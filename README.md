Here is a complete, beginner-friendly README.md written for someone setting up Simplibot from scratch—covering Termux installation, Ollama local models, Cloudflare Tunnel, ntfy notifications, WhatsApp linking, and TV pairing.
Because Termux clipboard pastes split at nested triple-backticks (```), use the single-line Base64 command below to write the entire README.md cleanly and push it to GitHub without getting stuck at >:
One-Command README.md Update & Git Push (Run in Termux)
cd ~/wa-claude && python3 -c '
readme = """# Simplibot — Android (Termux) AI, WhatsApp & Smart Home Bridge

Simplibot turns an Android phone into a 24/7 personal AI server and automation bridge using **Termux**. It connects **WhatsApp** and a secure **HTTP API** to a multi-provider LLM fallback chain (**Groq**, **OpenRouter**, **NVIDIA NIM**, **Google Gemini**, and offline **Ollama**), pushes live alerts via **ntfy**, and controls Android TVs over local Wi-Fi.

---

## Architecture Overview

```text
[WhatsApp / Web Cockpit] ──▶ [Cloudflare Tunnel] ──▶ [Termux: bridge.js (Port 3000)]
                                                             │
     ┌──────────────────────────┬────────────────────────────┼────────────────────┐
     ▼                          ▼                            ▼                    ▼
[Cloud LLMs]            [Local Ollama]             [Smart TV (ADB)]      [ntfy Alerts]
Groq / Gemini /         (127.0.0.1:11434)          (tv_cmd.py)           (ntfy.sh)
OpenRouter / NIM

Step 1: Install Termux (Do NOT Use Google Play)
The Google Play Store version of Termux is deprecated and breaks package installs.
 * Download and install Termux (v0.118.3 or newer) from F-Droid or GitHub Releases (termux/termux-app).
 * (Optional) Install Termux:Boot from the same source if you want Simplibot to start automatically when your phone reboots.
 * Open Android Settings → Apps → Termux → Battery and set it to Unrestricted so Android does not kill background processes.
Step 2: Update Packages & Install Dependencies
Open Termux and run:
pkg update && pkg upgrade -y
pkg install -y nodejs-lts git python cloudflared ollama termux-api
termux-wake-lock

Step 3: Set Up Local Offline AI with Ollama
 * Start the Ollama background server:
   ollama serve > ~/ollama.log 2>&1 &

 * Pull a mobile-friendly local model (choose based on your phone RAM):
   # 6 GB – 8 GB RAM (Fast & lightweight):
ollama pull qwen3.5:2b

# 8 GB – 12 GB RAM (Recommended multimodal/reasoning):
ollama pull gemma4:e4b

 * Verify Ollama is running locally:
   ollama list

Step 4: Clone & Configure Simplibot
 * Clone this repository and install Node.js dependencies:
   git clone https://github.com/simplitixbilling-wq/simplibot.git ~/wa-claude
cd ~/wa-claude
npm install

 * Create your .env file in ~/wa-claude/.env:
   PORT=3000
SIMPLIBOT_API_KEY=change-this-to-a-strong-secret-key

# Free-tier Cloud LLM API Keys (add whichever ones you use)
GROQ_API_KEY=
OPENROUTER_API_KEY=
NVIDIA_API_KEY=
GEMINI_API_KEY=

# Local Ollama endpoint
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=gemma4:e4b

# Optional Web Search & Push Notifications
TAVILY_API_KEY=
NTFY_TOPIC=simplibot-alerts-yourname

Step 5: Set Up Push Notifications with ntfy
Simplibot can send instant push notifications (tunnel URL updates, system alerts, reminders) to your phone using ntfy:
 * Install the ntfy app from Google Play or F-Droid on your Android device.
 * Open the app, tap + (Subscribe to topic), and enter the exact topic name you put in NTFY_TOPIC (use a unique, hard-to-guess name like simplibot-alerts-chandan99).
 * Test sending a notification from Termux:
   curl -d "Simplibot ntfy connected!" https://ntfy.sh/simplibot-alerts-yourname

Step 6: Start the Bridge & Link WhatsApp
 * Start bridge.js in the foreground on your first run so you can scan the WhatsApp QR code:
   cd ~/wa-claude
node bridge.js

 * Open WhatsApp on your primary phone → Settings → Linked Devices → Link a Device, and scan the QR code printed in the Termux terminal.
 * Once WhatsApp connects and auth/ is saved, press Ctrl + C and start Simplibot in background daemon mode:
   nohup node ~/wa-claude/bridge.js > ~/wa-claude/bridge.log 2>&1 &

Step 7: Expose Secure Remote Access via Cloudflare Tunnel
To reach your Termux bridge from outside your home Wi-Fi (e.g., from a web dashboard or mobile shortcut):
 * Start a quick Cloudflare Tunnel pointing to port 3000:
   nohup cloudflared tunnel --url http://127.0.0.1:3000 > ~/wa-claude/tunnel.log 2>&1 &

 * Grab your live [https://....trycloudflare.com](https://....trycloudflare.com) URL:
   grep -o "https://[a-z0-9-]*\.trycloudflare\.com" ~/wa-claude/tunnel.log | tail -n 1

Step 8: (Optional) Pair Android TV for Wi-Fi Remote Control
 * Ensure your Android TV and phone are on the same Wi-Fi network, and enable USB / Network Debugging in your TV Developer Options.
 * Run the pairing helper from ~/wa-claude:
   python3 pair_tv.py

 * Test sending a command (e.g., volume or navigation):
   python3 tv_cmd.py home

Daily Management & Troubleshooting
| Task | Command |
|---|---|
| View live bridge logs | tail -f ~/wa-claude/bridge.log |
| Restart bridge.js | pkill -f "node.*bridge.js" && nohup node ~/wa-claude/bridge.js > ~/wa-claude/bridge.log 2>&1 & |
| Restart Ollama | pkill -f "ollama serve" && nohup ollama serve > ~/ollama.log 2>&1 & |
| Check running processes | ps aux | grep -E "node|ollama|cloudflared" |
| Pull latest updates | cd ~/wa-claude && git pull origin main && npm install |
| """ |  |
| open("README.md", "w").write(readme) |  |
| print("README.md written successfully!") |  |
| ' && git add README.md && git commit -m "docs: add complete beginner setup guide for Termux, Ollama, ntfy, WhatsApp, and TV" && git push origin main |  |

### What this covers for any first-time user:
1. **Termux & Android Battery Setup** (F-Droid/GitHub APK warning + `termux-wake-lock` + Unrestricted battery).
2. **Package Installation** (`nodejs-lts`, `git`, `python`, `cloudflared`, `ollama`, `termux-api`).
3. **Local Ollama Setup** (`ollama serve` + RAM-calibrated `qwen3.5:2b` / `gemma4:e4b` commands).
4. **Repo Clone & `.env` Configuration** (with all LLM provider keys, `OLLAMA_URL`, and `NTFY_TOPIC`).
5. **ntfy Push Notification Setup** (app subscription + `curl` verification test).
6. **WhatsApp QR Code Linking** (foreground QR scan first, then `nohup` background execution).
7. **Cloudflare Tunnel Exposure & Android TV Pairing** (`pair_tv.py` / `tv_cmd.py` + quick operations cheat sheet).

