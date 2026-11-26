#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "🚀 Installing Simplibot dependencies on Termux..."
pkg update -y && pkg upgrade -y
pkg install -y nodejs python git clang cmake make ffmpeg termux-api

echo "📦 Installing Node.js packages..."
if [ ! -f package.json ]; then
  npm init -y
fi
npm install @whiskeysockets/baileys pino qrcode-terminal pdf-parse

echo "🐍 Installing Python Android TV Remote library..."
pip install --upgrade pip androidtvremote2

echo "🎙️ Setting up whisper.cpp for offline voice notes..."
if [ ! -d "$HOME/whisper.cpp" ]; then
  git clone https://github.com/ggerganov/whisper.cpp "$HOME/whisper.cpp"
  cmake -B "$HOME/whisper.cpp/build" -S "$HOME/whisper.cpp"
  cmake --build "$HOME/whisper.cpp/build" --config Release -j4
  bash "$HOME/whisper.cpp/models/download-ggml-model.sh" tiny
fi

mkdir -p "$HOME/simplibot/docs"

echo ""
echo "✅ Base installation complete!"
echo "Next steps:"
echo "1. Install Ollama and pull Gemma 4 E2B:  ollama pull gemma4:e2b"
echo "2. (Optional) Add Tavily key:          export TAVILY_API_KEY='tvly-xxx'"
echo "3. (Optional) Pair Android TV once to generate ~/cert.pem and ~/key.pem"
echo "4. Start Ollama ('ollama serve') and run: node bridge.js"
