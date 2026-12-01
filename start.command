#!/bin/bash
# Veil · © 2026 Silverlight DevTech. All rights reserved.
# Double-click to run Veil on a Mac (or run ./start.command on Linux).
# Close this window to stop. Needs Node.js 22 or later.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js wasn't found. Install Node 22 or later from https://nodejs.org/ and try again."
  read -r -p "Press Return to close."
  exit 1
fi
node scripts/serve.mjs --open
