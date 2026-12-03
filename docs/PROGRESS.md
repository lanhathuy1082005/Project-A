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
- Faces: one face ≥112 px; MiniFASNet on the straight frame (mn3 logged only, see docx); liveness challenge (straight/left/right, server's
  random order, nose-vs-eyes yaw, same person) via `/face/liveness`; MTCNN default
  (`FACE_DETECTOR=retinaface` ~4 s/frame here). UUID files in `FACE_STORAGE_DIR`.
- Kiosk (Phase 4): `KIOSK_KEY` entered once per tablet; no PIN, no login on the tablet.
  Registration (`/face/register`) for any directory student/teacher, never overwrites
  (admin clears via `DELETE /api/admin/users/:id/face`); creates the account with no
  password yet (first login sets it). Attendance (`/kiosk`): 1:N identify (threshold 0.5,
  margin 0.08), window 10 min before → 20 min after start, QR `ATT:<token>` (60 s, hashed,
  single use), redeemed in the app's Check in; rows in `attendance` (one per session).
  Admin alerts: 3 failed IDs in a row within 10 min (once per streak), every spoof hit.
- Web dev server is https (mkcert) and proxies `/api`; leave `VITE_API_URL` empty.
- Demo: `npm run set-ip` after a network change; `SERVE_WEB=true` + `npm run build:served`
  serves web + API on one origin (http PORT for phones, https HTTPS_PORT if certs set).
  `npm run reset:demo -- --yes` backs up, then clears activity + non-admin users (keeps
  items, units, QR links, labs, classes, admins); see `docs/DEMO_OVERVIEW.md`.

## Done
- loan-scan-flow, phase1-4 branches (see git log); phase5-admin-demo (PR #4): admin web
  pages, same-origin serving, set-ip, reset:demo, README startup steps; Project-B UI port
  (phu1009/Project-B-Qualcomm-Lab dbeec05: branding, webcam QR, remember-login, History scope).
- feature/face-liveness: liveness challenge (Python 29 tests, backend face tests updated).

## Next
- Rehearse on the tablet: tune yaw limits and the mn3 threshold from the Python log.

## Open
- Not yet tried with real faces, a tablet or a phone camera. Admin pages not seen logged
  in (no admin password available to the agent); kiosk/registration pages checked.
- No delete-account endpoint (call `deleteUserFaces()`).
