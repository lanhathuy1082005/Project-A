# Progress

## Decisions
- Loan record stays `reservations`; schema changes are new numbered migrations (`npm run migrate`).
- Scanning: QR first for single items; kits picked from list (`KIT_QR_REQUIRED=false`),
  kit returns by contents only; failed return scans never block (`return_flag`).
- Faces: one face ≥112 px + anti-spoofing on register/verify; UUID files in `FACE_STORAGE_DIR`.
- Directory (`services/mockDirectory.js`): users (user1-5, teacher1-3) and classes with
  teacher + students, synced at backend start. `npm run seed:demo` = class starting now.
- Borrow basis (`borrowRules.js`): own class now → due at its end; else approved window
  (`borrow_permissions`) for item or lab → due at its end; else 403 `request_required`.
- Notifications: in-app only, event ones in the event's transaction, minute job deduped.
- Requests: student lab usage = free teacher AND admin; personal = admin (YouTube link +
  PDF, `REQUEST_PDF_MAX_MB` 5–10); coursework = class teacher AND admin; extracurricular
  = admin (teacher told); teacher requests = admin. Deny needs a reason. Approval creates
  the window. Notes/complaints reuse `feedback`.
- Watch: one notification per watcher when the admin's check makes a unit Available.

## Done
- loan-scan-flow, phase1-fixes, phase2-foundations (see git log).
- feature/phase3-requests (85 backend tests): migrations 015–016, `/api/requests`
  (options, free-teachers, attachments, create, me, to-approve, decision, cancel),
  `/api/items` (catalog, watch); app: request form + list (teacher approvals),
  items with Notify me, notifications + unread count on Home, "Request permission"
  from the scanner. Checked in Expo web against the real backend.

## Now: Phase 4 (face registration + attendance), awaiting go-ahead
- Registration: no PIN (admin is not always there; risk accepted). Any directory borrower
  id (student/teacher). Page requires the device's KIOSK_KEY, entered once per tablet.
  An existing face is never overwritten from the page; an admin clears it first.
- Kiosk: KIOSK_KEY entered once on the tablet; 1:N identify against cached embeddings,
  threshold + margin over second best; QR `ATT:<token>` (hashed, 60 s, single use).
- Check-ins go to the existing `attendance` table (extended: session date, kiosk time,
  redeemed time, unique per user + class session); no separate face_checks table.
- Web gets https now via the existing vite-plugin-mkcert.
- Order: 017 attendance + tokens → Python embedding index + /face/identify → Node kiosk,
  check-in, registration gate → tests → web /face/register + /kiosk → app Check in.

## Next
- Phase 5: admin web (approve requests, classes, QR tokens, notifications) + demo setup.

## Open
- Uncommitted user change: `scan_service.py` default kit threshold 0.8 → 0.5.
- Native date picker and PDF upload on a phone not tried yet (web fallback was).
- Admin decisions on requests have backend endpoints only until Phase 5.
- No delete-account endpoint (call `deleteUserFaces()`); mock classes removed from
  the directory are not deleted from `timetable`.
