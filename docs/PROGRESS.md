# Progress

## Decisions
- Loan record stays `reservations`; schema changes are new numbered migrations (`npm run migrate`).
- Scanning: QR first for single items; kits picked from list (`KIT_QR_REQUIRED=false`),
  kit returns by contents only; failed return scans never block (`return_flag`).
- Directory (`mockDirectory.js`): users user1-5, teacher1-3 and classes, synced at start;
  `npm run seed:demo [-- --starts-in N]` = class starting now. Borrow basis: own class
  now, else approved window (`borrow_permissions`), else 403 `request_required`.
- Notifications in-app only (event ones in the event's transaction, minute job deduped).
- Requests: approvers per type (see requestService.js header); approval creates the window.
- Faces: one face ≥112 px + anti-spoofing; UUID files in `FACE_STORAGE_DIR` (`user_faces`).
- Kiosk (Phase 4): `KIOSK_KEY` entered once per tablet; no PIN, no login on the tablet.
  Registration (`/face/register`) for any directory student/teacher, never overwrites
  (admin clears via `DELETE /api/admin/users/:id/face`); creates the account with no
  password yet (first login sets it). Attendance (`/kiosk`): 1:N identify (threshold 0.5,
  margin 0.08), window 10 min before → 20 min after start, QR `ATT:<token>` (60 s, hashed,
  single use), redeemed in the app's Check in; rows in `attendance` (one per session).
  Admin alerts: 3 failed IDs in a row within 10 min (once per streak), every spoof hit.
- Web dev server is https (mkcert) and proxies `/api`; leave `VITE_API_URL` empty.

## Done
- loan-scan-flow, phase1-fixes, phase2-foundations, phase3-requests (see git log).
- feature/phase4-attendance (107 backend + 17 Python tests): migration 017, face index +
  /face/identify, kiosk + check-in API, web /kiosk and /face/register, app Check in.

## Next
- Phase 5: admin web (requests, classes, QR tokens, return flags, notifications, clear
  face) + demo readiness + README startup steps.

## Open
- Uncommitted user change: `scan_service.py` default kit threshold 0.8 → 0.5.
- Not yet tried with real faces or a tablet (browser pane does not trust the mkcert CA;
  https page, proxy and kiosk key checked with curl). Tablet must accept the cert.
- Old `attendance` rows (pre-017) have no session_date and include duplicates.
- No delete-account endpoint (call `deleteUserFaces()`).
