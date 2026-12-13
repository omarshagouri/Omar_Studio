# Shared iPhone runtime

Build one IPA with the five tools and the existing signed-update certificate. The branch bundles the local features from the review build with the real recording and processing flow. Existing GitHub Pages sites deploy independently.

| Module | Native capabilities included | Features that can be implemented through JS or the backend |
| --- | --- | --- |
| Meeting Assistant | AVFoundation recording, pause/resume, protected audio files, Keychain, clipboard and iOS sharing | Transcription, summary formats, search, follow-ups and processing retries |
| Universal Capture | Camera, selected photos via the system picker, Expo Files picker, app-private copies and outgoing sharing | Classification, OCR via the authenticated backend, exports and task creation |
| Personal Secretary | iOS local notification authorization, scheduled reminders and cancellation | Task logic, digest formatting and backend Gmail/Calendar connections |
| Padel Intelligence | Screenshot intake via Capture and the existing photo/file picker | Score extraction with human review, stats and backend Sheets connections |
| AmpCoreX Control Center | Existing file/photo intake via Capture and outgoing sharing | Pipeline status, analytics and scoped backend connections |

The runtime adds Apple system-framework calls to the existing `StudioDevice` module. It reuses Expo FileSystem for the document picker and React Native sharing. Photos access is limited to images selected through the system picker. The camera, microphone and reminders request permission only through the corresponding user action. No additional npm packages, App Groups, push entitlements or provider SDKs are required. Device push and an inbound iOS share extension would need a separate native change if those features are chosen later.

Use a reviewed `ios-native-*` tag for a native runtime build. Feature branch pushes no longer start IPA builds from this workflow. A later OTA audit uses the nearest native tag and its archived IPA, so a JavaScript feature does not need its own archive. For an OTA candidate, resolve the managed iOS runtime and compare it with the recorded fingerprint from the shipped IPA before using the protected OTA release tag. Keep the existing signing certificate. If the fingerprint changes because a native module, dependency, app configuration or certificate changes, build and install the next shared IPA.

On an iPhone, install the IPA over the existing app with the same Sideloadly identity. Verify existing meetings, record and pause/resume, then import a file and select or take a photo in Capture. Share an attachment, schedule a reminder on a future Secretary task, then complete it and verify cancellation. Padel opens Capture for match screenshots. AmpCoreX can send the next production action to Secretary.

Provider credentials belong in the backend's Cloudflare secrets. The app uses its separate Keychain token. The initial token was provisioned in Cloudflare and handed off privately. Rotate it only when needed through the backend secret and update the app connection after rotation.
