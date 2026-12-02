# Simplibot — Personal WhatsApp AI & Automation Assistant

Turn your Android phone into a private, self-hosted WhatsApp assistant that runs 24/7—no paid cloud server required.

---

## What It Does
* **AI Chat in WhatsApp:** Message yourself on WhatsApp to ask questions, summarize notes, or translate text using free cloud AI or offline local models.
* **Daily Automations & Reminders:** Schedule automatic morning briefings, commute routes, or custom tasks.
* **Smart Auto-Reply:** Automatically reply to incoming messages or missed calls when you are busy.
* **Android TV Remote:** Control your Android TV volume, mute, and home screen straight from WhatsApp.
* **Web Dashboard:** Manage workflows, settings, and live status from a browser page on your phone (`http://127.0.0.1:3000`).

---

## Step-by-Step Setup Guide (No Coding Required)

### Step 1: Install Termux on Your Android Phone
> **Important:** Do **not** install Termux from the Google Play Store (that version is outdated and will fail).

1. Download and install **Termux** from [F-Droid](https://f-droid.org/en/packages/com.termux/) or [GitHub Releases](https://github.com/termux/termux-app/releases).
2. Open the **Termux** app on your phone.

---

### Step 2: Download & Install Simplibot (One-Command Setup)
Copy this entire block, paste it into Termux, and press **Enter** (if Termux asks `[Y/n]`, type `Y` and press Enter):

```bash
pkg update -y && pkg install -y git nodejs python termux-services && \
git clone https://github.com/simplitixbilling-wq/simplibot.git ~/wa-claude && \
cd ~/wa-claude && \
cp .env.example .env && \
cp providers.example.json providers.json && \
chmod +x install.sh setup.sh run-ai.sh && \
./setup.sh && \
npm install --allow-git=all
```

---

### Step 3: Set Your Phone Number, Dashboard Password & AI Keys
1. Open your settings file in Termux:
   ```bash
   nano ~/wa-claude/.env
   ```
2. Update these values with your own details:
   * **`ALLOWED_NUMBER`** — Your WhatsApp phone number with country code (no `+` sign, e.g., `919876543210`).
   * **`API_KEY` / `DASHBOARD_KEY`** — Create your own secret password/key here. **You will need this key to log into the Web Dashboard.**
   * **`NTFY_TOPIC`** *(Optional)* — Your `ntfy.sh` topic name for phone alerts.
3. Save and exit: press **Ctrl + X**, then **Y**, then **Enter**.
4. *(Optional)* Add a free AI API key (Groq or OpenRouter) in `providers.json` so each user uses their own private AI quota:
   ```bash
   nano ~/wa-claude/providers.json
   ```

---

### Step 4: Link Your WhatsApp Account
1. Start the bot for the first time:
   ```bash
   cd ~/wa-claude && node bridge.js
   ```
2. A **QR code** will appear on your Termux screen.
3. Open **WhatsApp** on your phone → tap **⋮ (Menu)** → **Linked Devices** → **Link a Device** → scan the QR code.
   *(Tip: If scanning from the same phone, view the QR code on another screen or laptop.)*
4. Once Termux says **connected**, press **Ctrl + C** to stop the test run.

---

### Step 5: Keep Simplibot Running in the Background
Run these two commands so Simplibot stays active automatically:

```bash
sv-enable simplibot
sv start simplibot
```

To check if it is running anytime:
```bash
sv status simplibot
```

---

## Opening the Web Dashboard (`cockpit.html`)

1. Open Chrome (or any browser) on your phone and go to:
   ```text
   http://127.0.0.1:3000
   ```
2. When prompted for an **API Key / Access Key**, enter the exact key you set inside your `.env` file in **Step 3** (or check `cat ~/wa-claude/.env` in Termux if you forgot it).

---

## How to Use Simplibot

Open WhatsApp, go to **Message yourself** (your own chat), and send any of these commands:

### Everyday Commands
* Type **any normal question** (e.g., *"Summarize this message..."*) to chat with the AI.
* `/status` — Check if the bot is online and see active settings.
* `/translate <text>` or `/tr <text>` — Translate text quickly.
* `/clear` or `/reset` — Clear your AI conversation memory.
* `/notify <message>` — Send a push notification alert to your phone.

### Workflows & Schedules
* `/workflows` — See all saved automations and their schedules.
* `/run <name>` — Run a workflow right now (e.g., `/run morning`).
* `/reload` — Apply changes after editing `workflows.json`.
* `/addworkflow` (`/addwf`) — Create a new workflow directly from chat.
* `/delworkflow` (`/delwf`) — Delete an existing workflow.
* `/pause` or `/resume` — Temporarily pause or resume scheduled automations.

### AI, Documents & Smart Controls
* `/ai auto` | `/ai cloud` | `/ai local` — Switch between cloud AI and offline local AI.
* `/model <name>` — Switch the active AI model.
* `/autoreply` / `/callreply` — Turn automatic message or call replies on or off.
* `/folder <path>` & `/docs` — Index local folders and ask questions about your documents.
* `/tv`, `/vol`, `/mute`, `/unmute`, `/home` — Control a paired Android TV.

---

## Troubleshooting
* **Can't log into the Web Dashboard:** Run `cat ~/wa-claude/.env` in Termux to view your configured dashboard API key, and paste that exact key into the dashboard login prompt.
* **Bot stopped after restarting phone:** Open Termux and run `sv start simplibot`.
* **Need to re-link WhatsApp:** Delete the `auth` folder (`rm -rf ~/wa-claude/auth/*`), run `node bridge.js`, and scan the new QR code.
