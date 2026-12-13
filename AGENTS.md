# Omar Studio — project-wide agent instructions

These rules apply to every agent and task in this repository. Read them before making changes. The owner's latest explicit instructions take priority over older project documentation; never treat an older IPA installation procedure as permission to build a new IPA.

## 1. Mandatory OTA-only development

- Omar Studio v0.3.0 is installed on the owner's iPhone. The permanent native baseline is tag `ios-native-studio-v0.3.0`, runtime `93a65d7bc98fe0b1741473b273b422631cab7000`.
- All feature development and delivery must be wireless (signed OTA). No new IPA, native build, PC installation, Sideloadly setup, or dependency/native configuration change for feature updates. Do not change the native source, app configuration, dependency lockfile, native entitlements, bundle identity, or public OTA signing certificate. Do not restore the retired IPA workflow.
- Use the installed microphone/recording controls, camera, system Photos and Files pickers, outgoing sharing, clipboard, local reminders and Keychain. Implement additional functionality in TypeScript/JavaScript or the authenticated backend. If a capability genuinely cannot be delivered on this runtime, find a compatible alternative; report an unavoidable limitation rather than silently changing the baseline.
- Check the candidate runtime against the exact frozen fingerprint before publishing. A mismatch is a release blocker; resolve it without changing the native baseline. Apple signing renewal is separate from OTA feature delivery; do not promise OTA can renew Apple signing.
- Preserve existing local data and rollback compatibility. Never force a reload during a recording or other active work.

## 2. Scope and development priorities

- Build useful, complete features for the five existing modules: Meeting Assistant, Personal Secretary, Universal Capture, Padel Intelligence and Studio Control Center. Prioritize working functionality over infrastructure experiments and repetitive validation.
- Meeting Assistant: recording, pause/resume/stop, authenticated transcription, summaries, decisions/actions, searchable history, edit/copy/share; preserve recordings and transcripts on processing failure.
- Secretary and Capture: reuse the authenticated analysis backend; preserve tasks, reminders, captures and attachments. For Padel, retain scoring rules (win +25, loss -15, draw +5) and distinguish confirmed results from estimates. Keep Studio integrations scoped to the existing services.
- Read the relevant current source, `docs/frozen-runtime.md`, `docs/native-baseline.md`, `ota/README.md`, and applicable project records. Use existing working components, settings, endpoints and services. Do not redo completed work, change unrelated services or start unrelated tasks.
- The private project reference is the owner's Google Drive document “Omar Studio — Project Master Record & OTA Recovery Guide”. Consult it when authorized and available. Keep that record current with material confirmed milestones and decisions when requested or as part of an explicitly authorized handover; never copy its restricted credential inventory into this repository.

## 3. Autonomous execution and minimal owner involvement

- Own the complete requested workflow: inspect, implement, test, diagnose, fix, publish through the existing approved release path, and verify. Do not stop at a plan when the owner requested implementation. Work within the granted permissions; never circumvent access controls or release approval.
- Automate checks and deployment. Reuse reliable evidence of successful, unchanged checks; do not repeat full credential audits, ask the owner to rerun successful tests, or require unnecessary screenshots, installations or manual verification. Perform the required targeted and CI checks for each relevant change.
- Investigate and fix ordinary failures independently. Ask the owner only for an essential unavailable credential, genuinely unavoidable action, critical security decision, or a decision affecting project scope. Explain the exact blocker and one concrete next step.
- Do not make the owner generate tokens, copy existing provider keys between services, or configure routine settings when the agent can securely do so with authorized access. Check existing configuration and private project records first. Use OpenAI, Gemini and Claude credentials from authorized private sources only where required; do not invent values.
- If a secret must be created, generate it securely, provision it directly in the intended secret store and verify the connection without logging it. Reuse existing valid tokens; never rotate working secrets without need and authorization.
- If the owner needs a credential or a deliverable, actually provide an accessible private attachment or other authorized secure handoff and verify it is available to the owner. Saving a file in a cloud working directory is not delivery. Complete essential handoffs before long-running optional work, so a usage limit cannot strand them. Never publish credentials as public GitHub artifacts or commit them.

## 4. Build and test commands

Use Node 24 (see `.nvmrc`) and the existing npm lockfile. Run from the repository root. Install only the locked dependencies with `npm ci`; dependency changes are not an acceptable workaround for OTA restrictions.

```sh
npm ci
npm run typecheck
npm run lint
npm test
node --test backend/*.test.mjs
EXPO_OFFLINE=1 npx --no-install expo install --check
```

For app changes, also run the frozen-runtime and JavaScript bundle checks:

```sh
export OMAR_REQUIRE_OTA=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1
runtime="$(npx --no-install expo-updates runtimeversion:resolve --platform ios --workflow managed | node -e 'process.stdout.write(JSON.parse(require("node:fs").readFileSync(0,"utf8")).runtimeVersion)')"
test "$runtime" = "93a65d7bc98fe0b1741473b273b422631cab7000"
node ota/check-certificate.mjs
npx --no-install expo export --platform ios --output-dir dist
git diff --check
```

- `npm start` starts the Expo development server. Use existing compatible tooling for UI validation; do not generate a native development build.
- In Codex cloud with a read-only home, set `npm_config_cache=/tmp/omar-npm` and `EXPO_HOME=/tmp/omar-expo`. Linux supports static checks and iOS JS export, not physical device verification.
- Run relevant tests for the changed logic, including error paths and data persistence. Do not claim device tests, live provider calls or deployment succeeded without evidence. For documentation-only changes, inspect the diff and content; no redundant app build or release.

## 5. Coding conventions and security

- Use TypeScript and the existing architecture: typed routes in `src/app`, feature screens in `src/features`, shared components/theme in `src/ui`, workspace persistence and integration logic in `src/workspace`, backend under `backend/`, and Node domain tests under `tests/`. Keep domain logic independent of React Native.
- Follow existing naming, formatting and lint rules; prefer small, focused changes and reuse shared components. Preserve system appearance, Dynamic Type, VoiceOver labels, safe areas and responsive iPhone layouts. Check small and large screens where available.
- Preserve user data on errors, migrations and rollbacks. Request permissions only when the corresponding user action requires them. Handle loading, empty, offline, failure and retry states; do not report success before persistence or processing completes.
- This is a public repository. Keep all actual secret values, private signing keys, tokens, personal recordings, transcripts and private records out of source, commits, PRs, logs, app bundles, Expo public variables and public artifacts. Use existing Cloudflare/GitHub secret stores and device-only Keychain. The backend authenticates requests and holds provider keys; never embed provider keys in the client.
- The existing Meeting API is `https://ampcorex-omar-api.pages.dev`. App access uses `STUDIO_ACCESS_TOKEN` in Cloudflare (deployment input `OMAR_API_ACCESS_TOKEN`); OpenAI provider configuration uses `OMAR_API_OPENAI_API_KEY` in Actions. Preserve existing credentials and separate app authentication from provider authentication. Do not claim live AI works until verified.
- Do not modify unrelated website deployments, DNS, production services, permissions or sharing. Obtain explicit authorization for material security or infrastructure changes.

## 6. Git, PR and wireless release guidelines

- Inspect the latest branch and working tree first. Develop on a focused branch from the current approved baseline, preserve existing changes, and keep PRs separate from `main`. The maintainer controls merging unless explicitly authorized otherwise. No force pushes, unrelated changes or secret-bearing commits. Use descriptive commit messages.
- Before PR, run applicable checks in section 4. Describe user-facing changes, files/areas affected, validation evidence, remaining limitations and any risks. Confirm frozen-runtime compatibility and no native changes for app releases.
- For authorized feature delivery, use the existing signed OTA workflow with a new `ota-ios-release-studio-v030-*` release tag and the `ota-production` environment. Keep `OMAR_OTA_PUBLISH_ENABLED` and existing approval controls intact; request approval only when the configured gate genuinely requires it. Do not bypass the gate or alter it without authorization.
- Verify the published signed production manifest, assets and expected runtime through the workflow. Keep Expo structured-field signature serialization as `sig="BASE64"` (not `sig=:BASE64:`), the existing certificate, and the private R2 bucket. Preserve rollback support. Audit unchanged credentials only when evidence indicates a problem.
- Use the existing authorized backend deployment path for backend changes. Do not assume a main-branch push deploys the backend; inspect workflow branch filters before deployment. No IPA is needed for compatible backend changes.
- Report the actual status concisely: what is completed, test and deployment results, update ID or relevant workflow link, any genuine blocker and the single essential user action if applicable. Distinguish code committed, OTA published, and update installed on the physical phone.
