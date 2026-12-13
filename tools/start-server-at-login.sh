#!/bin/bash
# Run once. Makes the Mac start the practice server by itself every time you log in, and restart it if it stops.
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"
plist="$HOME/Library/LaunchAgents/com.example.bakeryorders.server.plist"
cat > "$plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.example.bakeryorders.server</string>
<key>ProgramArguments</key><array><string>$here/tools/keep-server-running.sh</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>$(dirname "$(command -v node)"):/usr/bin:/bin</string></dict>
</dict></plist>
P
launchctl unload "$plist" 2>/dev/null || true
pkill -f keep-server-running.sh 2>/dev/null || true
kill $(lsof -tiTCP:3077 -sTCP:LISTEN) 2>/dev/null || true
launchctl load "$plist"
echo "Done. The server starts at login now. To undo: launchctl unload $plist && rm $plist"
