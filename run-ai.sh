#!/data/data/com.termux/files/usr/bin/bash
if sv status simplibot | grep -q "^run:"; then
  echo "✨ Simplibot Web AI & WhatsApp are already running!"
else
  echo "🚀 Starting Simplibot via termux-services..."
  sv up simplibot
  sleep 2
fi
cat ~/wa-claude/active_url.txt
