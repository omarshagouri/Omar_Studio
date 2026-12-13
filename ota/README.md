# Omar Studio iOS updates

The iOS app checks for updates on launch and foreground, and Settings can check on demand. The embedded bundle or a previously downloaded compatible bundle starts immediately offline. Expo verifies the signed manifest or rollback directive and uses the manifest's hashes to verify assets. Downloading never calls `reloadAsync`. Under normal operation the app switches versions on a subsequent cold launch, leaving active meetings running during checks and downloads. Expo's native error recovery can check for a fix after a fatal launch error. Completed demo meetings are stored in the app sandbox under `omar-studio.meeting-history.v1`. Keep future data migrations readable by both a new release and its rollback target. Demo history held only in RAM by the pre-OTA app cannot be recovered after that app closes.

## 1. Create the OTA service

Use a Cloudflare Pages Direct Upload project and a private R2 bucket in the same account. Do not enable the R2 public endpoint. No database, VM, Expo hosting, or paid DNS migration is needed. Check Cloudflare's current Pages Functions and R2 quotas for your expected traffic.

After creating the R2 bucket, configure the repository Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Give the token Cloudflare Pages Edit access for the OTA account. The **Deploy Omar Studio OTA service** workflow runs from `feat/signed-ota`. It creates the Direct Upload project if needed, deploys the Pages Functions with the `UPDATES` binding from `ota/wrangler.toml`, probes an unused runtime against production, and registers the custom domain. The Actions summary reports the actual `pages.dev` target and domain status. This workflow deploys the service without publishing update data.

### Namecheap Advanced DNS

Add this record if Namecheap is the authoritative DNS provider, or add the equivalent record at the authoritative provider.

| Type | Host | Value | TTL |
| --- | --- | --- | --- |
| CNAME Record | `omar-updates` | `ampcorex-omar-updates.pages.dev` | Automatic |

The record assumes the Pages project name above was allocated. If a record already occupies `omar-updates`, verify ownership and plan its cutover before changing it. Keep the existing nameservers, apex, mail records, and `omar`, `omar-api`, and `omar-staging` records intact. The browser, backend, and future staging hosts need their own provider-assigned targets before any new records are added. Verify that Cloudflare shows the OTA domain as active with a valid HTTPS certificate.

## 2. Create the production trust anchor

Run this on a trusted computer from the repository root with Node 24 and dependencies installed. Use new, empty output directories outside the checkout.

```sh
umask 077
npx expo-updates codesigning:generate \
  --key-output-directory "$HOME/omar-ota-signing/keys" \
  --certificate-output-directory "$HOME/omar-ota-signing/certificate" \
  --certificate-validity-duration-years 3 \
  --certificate-common-name "AmpCoreX Omar Studio OTA"
tr -d '\r' < "$HOME/omar-ota-signing/certificate/certificate.pem" > ota/certificate.pem
node ota/check-certificate.mjs
git add -- ota/certificate.pem
git diff --cached --name-only
```

Commit only the public certificate on `feat/signed-ota` and push that branch. The private PEM is at `$HOME/omar-ota-signing/keys/private-key.pem`. Keep it readable only by your account, on an encrypted volume, and keep an encrypted backup in a trusted vault. Avoid placing it in a synced checkout, terminal output, chat, or an Actions artifact. The certificate fingerprint printed by the check is public. A Release build produced with `OMAR_REQUIRE_OTA=1` fails if the certificate is absent. Development builds can run without OTA. The certificate digest is part of Expo's native configuration and used as the signature key ID. Treat certificate rotation as a native reinstallation milestone and plan it before expiration. If the key is compromised, remove publisher access, stop serving the affected runtime, and ship a native build with a new trust anchor.

## 3. Configure GitHub release approval

In GitHub **Settings → Environments**, create `ota-production`. Add the release owner as a required reviewer, enable **Prevent self-review**, and disable administrator bypass. Under **Deployment branches and tags**, choose **Selected branches and tags**, then add tag rules `ota-ios-release-*` and `ota-ios-rollback-*`. Protect both tag patterns against unauthorized creation, movement, and deletion in repository rulesets. Leave the publish job disabled if required reviewers are unavailable. With self-review prevented, another trusted maintainer must initiate the tag so the release owner can review it.

| Where | Name | Value |
| --- | --- | --- |
| Environment secret | `OTA_SIGNING_PRIVATE_KEY` | Contents of the private PEM from step 2 |
| Environment secret | `R2_ACCESS_KEY_ID` | R2 S3 access key ID for an Object Read & Write token scoped to the OTA bucket |
| Environment secret | `R2_SECRET_ACCESS_KEY` | Secret access key for that same bucket-scoped token |
| Repository secret | `CLOUDFLARE_ACCOUNT_ID` | Existing account ID for the OTA bucket |

Store the secrets directly in GitHub environment settings or pipe the private PEM into GitHub CLI from your trusted computer with `gh secret set OTA_SIGNING_PRIVATE_KEY --env ota-production --repo omarshagouri/Omar_Studio < "$HOME/omar-ota-signing/keys/private-key.pem"`. The existing `CLOUDFLARE_API_TOKEN` remains for deploying Pages. Create the separate R2 key pair through Cloudflare R2 **Manage API Tokens** with **Object Read & Write** scoped to `ampcorex-omar-ota-production`.

The publication workflow skips its job unless the repository Actions variable `OMAR_OTA_PUBLISH_ENABLED` is set to `true`. Leave it unset until the owner approves enabling production publishing and the protected environment is verified. A tagged commit carries the workflow and can run without a merge. Tags starting with `ota-ios-release-audit-` exclusively run compatibility and credential checks. Start an audit from a candidate descended from the shipped `ios-native-*` tag. On older branches without a native tag, the audit uses the parent commit. It compares against that IPA and then requests protected-environment approval for an in-memory signing challenge and a read-only R2 request. Audit approval cannot publish a release. When an approved release is ready, review the exact commit, runtime and workflow before approving its environment deployment. From the reviewed commit containing the public certificate and workflow:

```sh
git tag -a ota-ios-release-20261212-1 -m "Omar Studio iOS OTA"
git push origin refs/tags/ota-ios-release-20261212-1
```

The job runs checks, resolves the iOS native fingerprint and exports the bundle. It uploads content-addressed assets before advancing the runtime-specific pointer. Retain old assets and release envelopes while any deployed binary or release may rely on them. Use a single publisher and leave the bucket private. Do not edit channel objects by hand.

If the installed runtime and release runtime differ, ship a new IPA. In particular, native dependency, native configuration, and signing certificate changes require a rebuild. Resolve the candidate runtime locally before approving the job and compare it with Settings on the target iPhone. The job also prints the runtime after publishing.

## 4. Build and sideload the initial native release

Push the public certificate to `feat/signed-ota` to trigger **Build OTA-enabled iPhone IPA**. Download the artifact from the run’s summary. It contains `Omar-Studio-OTA.ipa`, a SHA-256 checksum, and a link to the workflow summary with the runtime. A build without the public production certificate produces `Omar-Studio-OTA-validation.ipa` with a disposable trust anchor for install and offline smoke tests. The runner removes its temporary key. This validation build requires replacement with the production IPA before it can receive production updates.

Unzip the GitHub artifact. Verify the checksum with `shasum -a 256 -c Omar-Studio-OTA.ipa.sha256` on macOS, or `Get-FileHash .\Omar-Studio-OTA.ipa -Algorithm SHA256` on Windows and compare with the checksum file. Use the validation filename for the validation build.

In Sideloadly on macOS or Windows, connect and trust your iPhone, select it, then open the IPA and sign it with your Apple account. Follow the prompts for Developer Mode and provisioning. Keep the resolved bundle ID and signing team consistent between installs, and install over the existing app to retain its sandbox. Removing the app or changing its identity can discard data. Apple provisioning and expiration apply independently of the OTA certificate. The GitHub build has no Apple signing credentials because Sideloadly handles device signing.

## 5. Verify launch, rollback, and recovery

1. Launch the IPA offline. Confirm Settings shows the built-in version and a runtime. Record a demo meeting and check that history survives a cold launch.
2. After explicit release approval, publish a visible JS-only change for the same production runtime. Check from Settings and from a fresh app launch. While an update downloads, keep a demo meeting running and confirm its timer continues. Stop the meeting and confirm the new update ID and retained history after a cold launch.
3. Probe an unused 40-character runtime and expect HTTP 204. For the installed runtime after publication, expect HTTP 200 with an `expo-signature` header.

   ```sh
   curl -i https://omar-updates.ampcorex.com/manifest \
     -H 'expo-protocol-version: 1' -H 'expo-platform: ios' \
     -H 'expo-runtime-version: 0000000000000000000000000000000000000000'
   ```

4. To roll back to the embedded bundle, tag the reviewed commit for the affected runtime with a fresh `ota-ios-rollback-*` tag and push it through the same approval process. Check for the rollback, relaunch, and verify retained history. To restore a previous OTA release, publish its reviewed code with a fresh `ota-ios-release-*` tag for the same runtime. This generates a new, later manifest instead of pointing at an older timestamp that clients could ignore.
5. Confirm a cold launch still works offline after an OTA. Test rejection of a tampered manifest or asset against an isolated test service before production use.
