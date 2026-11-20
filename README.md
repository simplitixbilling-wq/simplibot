# Simplibot — Turn a Spare Android Phone into a 24/7 WhatsApp AI & Smart Home Server

Have an old or spare Android phone sitting in a drawer? Connect it to home Wi-Fi, plug it into a charger, and turn it into a **private, 24/7 local AI & Smart Home server**—with **zero monthly subscriptions**.

Once set up on your spare phone, you simply message it from your **primary daily phone** on WhatsApp to ask AI questions, search the live web, transcribe voice notes, query your PDFs/notes, and control your Android TV.

---

## 📱 Spare Phone Requirements (Read Before Starting)

Because the AI model (`gemma4:e2b`) runs directly inside the spare phone’s memory without cloud servers, check your spare phone specs first:

| Requirement | Minimum | Recommended |
| :--- | :--- | :--- |
| **Spare Phone RAM** | **6 GB RAM** (remove/disable unused apps) | **8 GB or 12 GB RAM** (fast responses, never crashes) |
| **Free Storage** | **6 GB free space** | **10 GB+ free space** (for AI brain + voice model + docs) |
| **Android Version** | Android 8.0 or newer | Android 11 or newer |
| **Connection** | Home Wi-Fi + charger | Keep plugged in & connected to home Wi-Fi 24/7 |
| **WhatsApp Setup** | **Option A:** Linked Device to your main WhatsApp<br>**Option B:** Separate SIM/number on the spare phone | **Option A** lets you chat in your own *"Message Yourself"* chat |

> **⚠️ Note on 4 GB RAM Phones:** Older 4 GB RAM phones usually run out of memory and crash when loading `gemma4:e2b`. Use a spare phone with at least **6 GB RAM**.

---

## Step 1: Prepare the Spare Phone & Install Termux

Do **not** install Termux from the Google Play Store (that version is outdated and broken).

1. On your **spare phone**, open Chrome and download **F-Droid** from [f-droid.org](https://f-droid.org) (install the APK and allow *"Install from unknown sources"* if prompted).
2. Open **F-Droid**, search for **Termux**, and install it.
3. Open **Termux**—you will see a black terminal screen.
4. **Prevent Android from sleeping the server:**
   * Run `termux-wake-lock` inside Termux (tap **Allow** if prompted).
   * Go to Android **Settings → Apps → Termux → Battery** and select **Unrestricted**.
   * Go to **Settings → Wi-Fi** and ensure Wi-Fi stays on during sleep.

---

## Step 2: Install Simplibot on the Spare Phone

Copy and paste this entire block into Termux on your **spare phone** and press **Enter** (takes 5–10 minutes):

```bash
pkg update -y && pkg upgrade -y
pkg install -y git
git clone [https://github.com/simplitixbilling-wq/simplibot.git](https://github.com/simplitixbilling-wq/simplibot.git)
cd simplibot
chmod +x install.sh
./install.sh
```

---

## Step 3: Download the Offline AI Brain (`gemma4:e2b`)

Paste these commands into Termux on your **spare phone** (~3 GB download):

```bash
pkg install -y ollama
ollama serve &
sleep 3
ollama pull gemma4:e2b
```

Wait until it finishes and shows `success`.

---

## Step 4: Link WhatsApp & Start Your Server

1. Start the server in Termux:
   ```bash
   node bridge.js
   ```
2. A **QR code** will appear on the spare phone screen.
3. On your **primary daily phone**, open **WhatsApp → ⋮ (Menu) → Linked Devices → Link a Device** and scan the QR code on the spare phone.
4. Leave the spare phone plugged in on Wi-Fi. Open **"Message Yourself"** on your primary phone and send `/help`!

---

## Step 5: Optional Add-Ons (Live Web Search & Android TV Remote)

### A. Control Your Android TV / Google TV from Anywhere in the House
1. Ensure both the **spare phone** and your **Android TV** are on the same home Wi-Fi.
2. Run the pairing script in Termux and enter the 6-character code shown on your TV:
   ```bash
   python3 pair_tv.py
   cp cert.pem key.pem tv_cmd.py "$HOME/"
   ```
3. Edit `~/tv_cmd.py` (`nano ~/tv_cmd.py`) and set your TV IP address and MAC address (found under **TV Settings → Network & Internet**).

### B. Enable Live Internet Search (`/web`)
Get a free API key at [tavily.com](https://tavily.com) and run on the spare phone:
```bash
echo 'export TAVILY_API_KEY="tvly-paste-your-key-here"' >> ~/.bashrc
source ~/.bashrc
```

---

## 💬 Commands You Can Message from Your Daily Phone

* **Any question** (e.g., *"Summarize the pros and cons of electric cars"*) — Replies via local Gemma 4 (`🤖` prefix)
* `/web <question>` — Searches live internet + summarizes answer
* `/local <question>` — Forces pure offline AI answer
* `/wa <word>` — Searches past saved WhatsApp messages
* `/tv on` or `/tv off` — Turns your TV on or off
* `/vol up 5` or `/vol down 5` — Adjusts TV volume
* `/mute` or `/home` — Mutes TV or opens TV Home screen
* `/docs` and `/doc <question>` — Answers questions from PDF/TXT files stored in `~/simplibot/docs`
* `/autoreply on` or `/autoreply off` — Auto-replies to incoming DMs while you are busy
* `/callreply on` or `/callreply off` — Auto-declines calls with a polite voice-note prompt
