#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cp "$here/../src/app/PreviewFrame.web.tsx" src/app/
cp "$here/UpdatesCard.web.tsx.in" src/features/updates/UpdatesCard.web.tsx
cp "$here/usePipelineDashboard.web.ts.in" src/features/ampcorex/usePipelineDashboard.web.ts
node "$here/prepare.mjs" "$1"
EXPO_OFFLINE=1 EXPO_NO_TELEMETRY=1 node_modules/.bin/expo export --platform web --output-dir site
sed -i 's|<head>|<head><meta http-equiv="Content-Security-Policy" content="connect-src \x27self\x27; form-action \x27none\x27; base-uri \x27none\x27">|' site/index.html
echo "$2" > site/revision.txt
mkdir site/preview
cp site/{index.html,revision.txt} site/preview/
