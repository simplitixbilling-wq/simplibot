#!/data/data/com.termux/files/usr/bin/bash
PORT=3000

# Check if port 3000 or simplibot is already running
if nc -z localhost $PORT 2>/dev/null; then
  echo "✨ Simplibot cockpit server is already running!"
else
  echo "🚀 Starting Simplibot AI cockpit server..."
  # Ensure service is started via termux-services or direct node command
  if command -v sv &>/dev/null; then
    sv restart simplibot 2>/dev/null || sv up simplibot
  else
    nohup node bridge.js > /dev/null 2>&1 &
  fi
  
  # Wait a moment for it to spin up
  sleep 2
  if nc -z localhost $PORT 2>/dev/null; then
    echo "✅ Simplibot AI is now online!"
  else
    echo "⚠️ Failed to start automatically. Try running 'node bridge.js' manually."
  fi
fi
