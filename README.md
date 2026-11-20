# Simplibot — Your Personal Offline WhatsApp AI & Smart TV Remote

Turn an Android phone into a private, 24/7 WhatsApp AI assistant that runs completely offline on your device—no monthly AI subscriptions required. It chats using **Gemma 4**, transcribes voice notes, answers questions from your PDFs/notes, searches past WhatsApp messages, and controls your Android TV over Wi-Fi.

---

## 📱 Phone Requirements (Read Before Starting)

Because the AI brain (`gemma4:e2b`) runs directly inside your phone without cloud servers, check your phone specs first:

| Requirement | Minimum | Recommended |
| :--- | :--- | :--- |
| **Phone RAM** | **6 GB RAM** (close all background apps) | **8 GB or 12 GB RAM** (runs smoothly alongside WhatsApp) |
| **Free Storage** | **6 GB free space** | **10 GB free space** (for AI model + voice model) |
| **Android Version** | Android 8.0 or newer | Android 11 or newer |
| **Internet** | Needed once during setup | Not needed for offline AI chat (Wi-Fi needed only for web search & TV control) |

> **⚠️ Important for 4 GB RAM Phones:** Phones with 4 GB RAM will usually crash or freeze when loading the `gemma4:e2b` AI model. Use a phone with at least **6 GB RAM**.

---

## Step 1: Install Termux (Do NOT Use Google Play Store)

The Google Play Store version of Termux is outdated and will fail during installation.

1. Open your phone browser and download **F-Droid** from [f-droid.org](https://f-droid.org) (install the APK and allow "Install from unknown sources" if asked).
2. Open **F-Droid**, search for **Termux**, and install it.
3. Open **Termux**—you will see a black screen with white text where you can paste commands.
4. *(Recommended)* In Android **Settings → Apps → Termux → Battery**, set it to **Unrestricted** so Android does not stop your bot in the background.

---

## Step 2: Download Simplibot & Run the One-Click Installer

Copy the entire block below, paste it into Termux, and press **Enter** (wait 5–10 minutes while it installs all required tools):

```bash
pkg update -y && pkg upgrade -y
pkg install -y git
git clone [https://github.com/simplitixbilling-wq/simplibot.git](https://github.com/simplitixbilling-wq/simplibot.git)
cd simplibot
chmod +x install.sh
./install.sh
```

---

## Step 3: Install the Offline AI Brain (Gemma 4)

Paste these commands in Termux to install Ollama and download the Gemma 4 AI model (~3 GB download):

```bash
pkg install -y ollama
ollama serve &
sleep 3
ollama pull gemma4:e2b
```

Wait until it says `success`.

---

## Step 4: Connect Your WhatsApp

1. Start Simplibot:
   ```bash
   node bridge.js
   ```
2. A **QR code** will appear on your Termux screen.
3. Open **WhatsApp** on your phone (or secondary phone) → tap **⋮ (Menu)** → **Linked Devices** → **Link a Device** → scan the QR code.
4. Open your **"Message Yourself"** chat in WhatsApp and send `/help` to test it!

---

## Step 5: Optional Add-Ons

### A. Control Your Android TV / Google TV over Wi-Fi
1. Make sure your phone and TV are connected to the **same Wi-Fi**.
2. Run the pairing helper in Termux and type the 6-digit code shown on your TV screen:
   ```bash
   python3 pair_tv.py
   cp cert.pem key.pem tv_cmd.py "$HOME/"
   ```
3. Open `~/tv_cmd.py` (`nano ~/tv_cmd.py`) and enter your TV IP address and MAC address (found in **TV Settings → Network & Internet**).

### B. Enable Live Google/Web Search (`/web`)
Get a free API key from [tavily.com](https://tavily.com) and run:
```bash
echo 'export TAVILY_API_KEY="tvly-paste-your-key-here"' >> ~/.bashrc
source ~/.bashrc
```

---

## 💬 WhatsApp Commands You Can Send

* **Any normal question** (e.g., *"Explain SIP in simple words"*) — Replies using Gemma 4 (`🤖` icon shows it is the bot)
* `/web <question>` — Searches live internet + summarizes answer
* `/local <question>` — Pure offline AI answer (zero internet)
* `/wa <word>` — Searches your past saved WhatsApp messages
* `/tv on` or `/tv off` — Turns your TV on or off
* `/vol up 5` or `/vol down 5` — Increases or decreases TV volume
* `/mute` or `/home` — Mutes TV or goes to TV Home screen
* `/docs` and `/doc <question>` — Asks questions from PDF/TXT files placed inside `~/simplibot/docs`
* `/autoreply on` or `/autoreply off` — Auto-replies to incoming DMs while you are busy
* `/callreply on` or `/callreply off` — Automatically declines calls with a polite "please leave a voice note" message
