#!/data/data/com.termux/files/usr/bin/bash
echo "🔄 Restarting Simplibot (keeping active tunnel URL)..."
sv restart simplibot
sleep 3

echo "✅ Status:"
sv status simplibot simplibot-tunnel

echo "🌐 Current Web AI URL (unchanged):"
cat ~/wa-claude/active_url.txt
