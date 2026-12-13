# Omar Studio — project-wide agent instructions

These rules apply to every agent and task in this repository. Read them before making changes. The owner's latest explicit instructions take priority over older project documentation; never treat an older IPA installation procedure as permission to build a new IPA.

## 1. Mandatory OTA-only development

- Omar Studio v0.3.0 is installed on the owner's iPhone. The permanent native baseline is tag `ios-native-studio-v0.3.0`, runtime `93a65d7bc98fe0b1741473b273b422631cab7000`.
- Every change or edit Should get a clear version number V x.x.x and it should be clearly visualize in settings 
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

