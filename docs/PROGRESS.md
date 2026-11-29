# Progress

## Decisions
- Loan record stays `reservations`; schema changes are new numbered migrations (`npm run migrate`).
- Single items: QR token (`q.me-qr.com/<8>`) first, then AI check. Kits: picked from list while
  `KIT_QR_REQUIRED=false`; kit returns are checked by contents only.
- Failed/missing return scans never block: loan closes with `return_flag`.
- Kit frame is `unsure` only if > `KIT_MAX_WEAK_BOXES` (2) boxes are below 0.8 confidence.
- Per-frame debugging: `SCAN_DEBUG=true` (+ optional `SCAN_DEBUG_SAVE_DIR`).
- Faces: one face, min 112 px, DeepFace anti-spoofing (`FACE_ANTI_SPOOFING`), same rules on
  register and verify. Files in `FACE_STORAGE_DIR` (backend/storage/faces) with UUID names,
  mapped in `user_faces`; admin-only `GET /api/admin/users/:id/face`.

## Done
- feature/loan-scan-flow: migrations 004–010, loan/scan flow, flagged returns, scan debugging.
- feature/phase1-fixes (Phase 1 complete, 51 backend tests + 8 Python face-rule tests):
  1. Camera black after cancel: ownership store, remount key, Cancel waits for in-flight photo
     (untested on a device).
  2. Face checks on register + verify, 422 {reason, message} shown to the user.
  3. Face storage: migration 011 `user_faces`, `deleteUserFaces()`, orphan sweep at startup.

## Next
- Phase 2 backend foundations, Phase 3 requests, Phase 4 attendance, Phase 5 admin + demo.

## Open
- Uncommitted user change: `scan_service.py` default kit threshold 0.8 → 0.5.
- Anti-spoofing weights (2 × ~1.7 MB, from GitHub) download on the first Python start.
- No delete-account endpoint yet; call `deleteUserFaces()` from it when one exists.
- Faces registered before this branch (none on disk now) are not migrated.
