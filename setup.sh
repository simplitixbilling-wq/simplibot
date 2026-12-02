#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "=== 1. Updating Termux & Installing Core Packages ==="
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts git python cloudflared termux-services ollama zip unzip

echo "=== 2. Installing Node Dependencies ==="
cd ~/wa-claude
npm install

echo "=== 3. Pulling Local Gemma 4 Model ==="
ollama serve &
OLLAMA_PID=$!
sleep 5
ollama pull gemma4:e2b-it-q4_K_M || true
kill $OLLAMA_PID 2>/dev/null || true

echo "=== 4. Configuring Runit Service ==="
mkdir -p $PREFIX/var/service/simplibot/log
cat << 'SRV' > $PREFIX/var/service/simplibot/run
#!/data/data/com.termux/files/usr/bin/sh
exec 2>&1
cd /data/data/com.termux/files/home/wa-claude
exec node bridge.js
SRV

cat << 'LOG' > $PREFIX/var/service/simplibot/log/run
#!/data/data/com.termux/files/usr/bin/sh
exec svlogd -tt ./main
LOG

chmod +x $PREFIX/var/service/simplibot/run $PREFIX/var/service/simplibot/log/run

echo "=== Setup Complete! ==="
echo "1. Close and reopen Termux once so termux-services initializes."
echo "2. Run: sv up simplibot"
echo "3. Scan the WhatsApp QR code in logs/bridge output."
