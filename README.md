# Omar Studio

Omar Studio is a personal native iPhone app for AI-powered tools. Meeting Assistant records audio with pause and resume, preserves recordings on the iPhone, and uses a private authenticated API for transcription and structured notes.

## Development

Use Node 24 (see `.nvmrc`) with npm. The app uses Expo SDK 58, TypeScript, and React Navigation's native stack.

```sh
npm ci
npm start
```

In Codex cloud, if the home directory is read-only, set `npm_config_cache=/tmp/omar-npm`, `EXPO_HOME=/tmp/omar-expo` and `EXPO_NO_TELEMETRY=1` before running npm or Expo. Linux supports static checks and iOS JavaScript bundling. Use a Mac with Xcode and an iPhone simulator or physical iPhone to validate native behavior. On macOS, `npm run ios` opens an available compatible Expo client. For a native debug build, use `npx expo run:ios` with Xcode installed.

### Checks

```sh
npm run typecheck
npm run lint
npm test
node --test backend/*.test.mjs
npx expo install --check
npx expo export --platform ios --output-dir dist
```

The tests cover meeting session transitions, history ordering, pending status and duration formatting. The export checks that Metro can resolve and bundle the iOS entry point and assets. For device validation, open the dashboard, visit Settings in both system appearances, record, pause, resume and stop a short meeting, then open it from history. Check VoiceOver, large text and smaller iPhone layouts.

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/app` | App composition, providers and typed native navigation |
| `src/ui` | Shared light and dark palettes, typography, cards and controls |
| `src/features/dashboard` | Entry point for tools |
| `src/features/settings` | System appearance and meeting data information |
| `src/features/meetings` | Recording controls, durable history and transcript and summary screens |
| `tests` | Node tests for domain behavior |

New tools should own their screens and domain logic and register typed routes in `src/app`. The meeting session provider owns state across navigation. The timer uses the native recorder clock, so paused time is excluded.

## Credentials and meeting data

The phone stores the private backend access token in device-only iOS Keychain. The OpenAI key stays in Cloudflare Pages secrets. Audio and transcripts stay local until the user requests processing. The backend authenticates each request, bounds its size and forwards it to OpenAI without logging or storing meeting contents. A failed upload or summary keeps the recording and any saved transcript available to retry.

The Meeting Assistant API deploys to a dedicated Pages project from `feat/meeting-assistant`. Set the repository Actions secrets `OMAR_API_OPENAI_API_KEY` and `OMAR_API_ACCESS_TOKEN` and rerun the API workflow. Generate a random access token with `openssl rand -hex 32` and use that token in the app's Settings. The server exposes `/v1/transcribe` for M4A and `/v1/analyze` for meeting, task or general text, so Secretary and Universal Capture can reuse authentication and analysis.

The first release adds a native microphone module and therefore needs a new OTA-enabled IPA. Download the successful macOS build artifact and sideload it with the same app identity to retain existing history. After installation, test pause/resume and stop, open the meeting and tap **Transcribe and summarize**, then search for a phrase from the transcript and edit or share the notes. Turn networking off and confirm a failed processing attempt preserves local audio. Future JS-only releases can use the existing OTA workflow when their fingerprint matches the shipped IPA.

## Signed iOS updates

See the [OTA deployment and iPhone release guide](ota/README.md) for signing, GitHub approval, Namecheap DNS, rollback, and Sideloadly packaging.
