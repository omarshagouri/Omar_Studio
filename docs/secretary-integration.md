# Secretary personal Google integration — v0.3.12 candidate

OTA only. Existing saved private iPhone backend connection; existing local tasks and native reminder scheduling unchanged. Browser contains fictional sample only. No private data persisted by this feature. No Google writes, mail bodies, attachment reads, sending, completion, scheduling, AI or automatic background monitoring.

## Required personal OAuth authorization
Existing AmpCoreX grant is Drive/Sheets only (read-only diagnostic confirmed refresh success and actual scope list). Never widen or replace that grant. Use a separate personal OAuth client/grant with exactly:
- https://www.googleapis.com/auth/calendar.events.readonly
- https://www.googleapis.com/auth/gmail.metadata
- https://www.googleapis.com/auth/tasks.readonly

Enable Calendar, Gmail, Tasks APIs on the approved personal OAuth project/client. Use a confidential Web application OAuth client and an offline user consent flow (e.g. own credentials in Google OAuth Playground with its registered redirect URI). Select the intended personal Google account. External apps in Testing can have seven-day refresh-token expiration; check publishing status and applicable Google consent/verification requirements. Do not share the token in GitHub or chat.

In existing Cloudflare Pages production project ampcorex-omar-api, add secret bindings (not client-side variables):
SECRETARY_GOOGLE_CLIENT_ID
SECRETARY_GOOGLE_CLIENT_SECRET
SECRETARY_GOOGLE_REFRESH_TOKEN
SECRETARY_GOOGLE_ACCOUNT (exact intended account email)
No changes to existing bindings or Google grant. Verify selected account via Gmail profile; reject other scopes and account mismatch. The four values stay in the existing private backend.

## Release sequence
CI must pass at exact development head. Owner creates backend-agents-v0.3.12, same established backend tag prefix, after secrets are configured. Deployment gate checks existing and new secret binding types, existing pipeline and agent reads and anonymous denial, and a separate signed OIDC audience for content-free Secretary readiness booleans only. Private snapshot accepts only existing saved Studio auth, never GitHub identity. No personal content logged. After live checks pass, owner creates ota-ios-release-v0.3.12 at same SHA. OTA gate rejects premature release v0.3.12. Confirm signed OTA and both public preview URLs. Confirm actual phone display with expected calendar, mail and tasks. Readiness confirms source authorization, not device acceptance.

## Limits
Primary calendar next 30 days, at most 50 expanded events; inherited or explicit reminder offsets, unknown distinct from none. Gmail unread inbox metadata, up to 15 subjects, senders and dates, no body or attachments. Open tasks from first 10 lists, 30 per list; bounded results explicitly marked. Individual source failures are distinguished from empty data. Google Tasks dates are date-only, not inferred reminder times. Local tasks and reminders are separate and preserved. No cross-account merges.
