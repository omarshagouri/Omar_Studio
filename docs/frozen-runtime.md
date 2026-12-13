# OTA development for Omar Studio 0.3.0

The installed iPhone runtime is `93a65d7bc98fe0b1741473b273b422631cab7000`, shipped as `ios-native-studio-v0.3.0`. Keep the native source, Expo config, dependency lockfile and signing certificate fixed. Use the existing installed microphone, camera, Files and Photos pickers, share sheet, notifications and Keychain. The historical native tag retains its build workflow. This development branch carries only the OTA release workflow for iPhone distribution.

Release compatible code with an `ota-ios-release-studio-v030-*` tag. The workflow checks the exact fingerprint before export or upload. After publishing, it verifies the signed manifest, asset hashes and feature markers on the production HTTPS endpoint. A matching fingerprint uses the existing iPhone installation.

| Module | Compatible improvements |
| --- | --- |
| Meeting Assistant | Start notes independently of audio and edit transcripts, summaries, decisions and actions offline. |
| Universal Capture | Search and filter saved captures, preview attachments through the existing Files bridge, and save analysis with the capture. |
| Secretary | Edit tasks, track scheduled reminders, and cancel them. |
| Padel Intelligence | Correct match records and filter statistics by players and side. |
| AmpCoreX Control Center | Search and filter production work, edit stages and next actions, and send actions to Secretary. |
