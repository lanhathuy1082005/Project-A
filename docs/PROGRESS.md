# Progress

## Decisions
- Loan record stays `reservations`; schema changes are new numbered migrations (`npm run migrate`).
- Scanning: QR token first for single items; kits picked from list (`KIT_QR_REQUIRED=false`),
  kit returns by contents only; failed return scans never block (`return_flag`).
- Faces: one face ≥112 px + anti-spoofing on register and verify; files in
  `FACE_STORAGE_DIR` with UUID names (`user_faces`); admin-only `GET /api/admin/users/:id/face`.
- Directory (`services/mockDirectory.js`): users `{id, role}` (user1-5, teacher1-3) and
  classes naming teacher + students, synced into `timetable` at every backend start.
  Users are created on first login. Teachers use the student tabs until Phase 3.
- Borrow basis (`services/borrowRules.js`): own class period now (enrolled or teaching,
  course uses the item) → due at its end; else open `borrow_permissions` window for the
  item or the unit's lab → due at window end; else 403 `code: request_required`.
  Overdue = open and past `due_at`. Old loans backfilled to their class end.
- Notifications: in-app only; event ones in the event's transaction; minute job for
  overdue / due soon (`DUE_SOON_MINUTES`=15) / class within the hour, deduped per user.

## Done
- feature/loan-scan-flow: migrations 004–010, loan/scan flow, flagged returns.
- feature/phase1-fixes: camera cancel fix (untested on device), face checks, face storage.
- feature/phase2-foundations (70 backend tests): migrations 012–014, teacher role, class
  sync + `npm run seed:demo [-- --starts-in N --minutes M]`, due times + permission
  windows, notifications + `/api/notifications` (list, unread-count, read, read-all).

## Next
- Phase 3: requests + approvals (create `borrow_permissions`), watch list, app screens
  (request form on `request_required`, notification list + unread badge).
- Phase 4 attendance kiosk; Phase 5 admin web + demo readiness.

## Open
- Uncommitted user change: `scan_service.py` default kit threshold 0.8 → 0.5.
- No app notification UI yet (endpoints only). No delete-account endpoint
  (call `deleteUserFaces()` there). Attendance check still ignores lab time zone (Phase 4).
- Mock classes removed from the directory are not deleted from `timetable`.
