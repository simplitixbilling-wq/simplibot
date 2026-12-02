#!/data/data/com.termux/files/usr/bin/bash
cd ~/wa-claude || exit 1

echo "🛑 Stopping old Simplibot..."
pkill -f "node bridge.js" 2>/dev/null
sleep 2
pkill -9 -f "node bridge.js" 2>/dev/null

echo "🧹 Clearing stale WhatsApp session keys..."
rm -f ~/wa-claude/auth/session-*.json ~/wa-claude/auth/sender-key-*.json

echo "🚀 Starting Simplibot..."
nohup node bridge.js > ~/wa-claude/bridge.log 2>&1 &
sleep 2

echo "✅ Running:"
pgrep -af "node bridge.js"
