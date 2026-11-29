# Progress

## Decisions
- Loan record stays `reservations`; schema changes are new numbered migrations (`npm run migrate`).
- Single items: QR token (`q.me-qr.com/<8>`) first, then AI check. Kits: picked from list while
  `KIT_QR_REQUIRED=false`; kit returns are checked by contents only.
- Failed/missing return scans never block: loan closes with `return_flag`.
- Kit frame is `unsure` only if > `KIT_MAX_WEAK_BOXES` (2) boxes are below 0.8 confidence.
- Per-frame debugging: `SCAN_DEBUG=true` (+ optional `SCAN_DEBUG_SAVE_DIR`).

## Done (branch feature/loan-scan-flow)
- Migrations 004–010, loan/scan flow rewrite, flagged returns, 41 backend tests (`npm test`).
- Python: models load at startup from validated class maps.
- App: Single item / Kit modes, return scans, configurable timeouts.

## Now: Phase 1 (fixes), branch feature/phase1-fixes
1. Done (untested on device): camera ownership store, remount key, Cancel waits for in-flight photo.
2. Done: one face, min 112 px, anti-spoofing (FACE_ANTI_SPOOFING) on register + verify; 422 {reason,message}.
3. Face image storage.

## Next
- Phase 2 backend foundations, Phase 3 requests, Phase 4 attendance, Phase 5 admin + demo.

## Open
- Uncommitted user change: `scan_service.py` default kit threshold 0.8 → 0.5.
