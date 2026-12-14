# AmpCoreX Step 1 — read-only pipeline endpoint contract

Client requests GET /v1/ampcorex/pipelines through the existing private HTTPS backend, with the existing saved Bearer token. No additional login, token entry or provider keys on the device. No production writes or agent executions.

Return HTTP 200 and JSON:
- syncedAt: ISO-8601 UTC timestamp of the successful complete read.
- tabs: exactly sixteen entries (eight active tabs for SF and LF each). Each entry has format: SF or LF; tab: Scored, Scripted, Recorded, Metadata, Thumbnail, Visualized, Rendered or Covered; rows: 2D array including headers. Empty tabs must still include their header. Return all populated records, not a partial page.
- Only return the required columns: ID, Title or Topic, Date, Score, Status, Cost usd. For LF Thumbnail, status may be Assembled as the original header. Preserve raw status and missing values. Google Sheets serial dates and ISO strings are accepted. Use real source data, no example or fixture values in production.
- Both source sheets must succeed before returning a snapshot; on partial failure return a non-2xx response, never a partial successful dataset. Enforce existing authentication before data access, return Cache-Control: private, no-store, no permissive CORS, no credentials or private Drive file IDs. Avoid logging row contents.
- The client projects and validates all sixteen tabs, consolidates rows, preserves original display IDs, classifies status and calculates costs. The app uses a private native-only AsyncStorage snapshot and never reads or displays production data in web previews.
- Source IDs are specified in the private development tracker. Implement server integration with existing read-only Google/Windmill authorization, no new infrastructure and no modifications to production scripts/schedules/rows.
