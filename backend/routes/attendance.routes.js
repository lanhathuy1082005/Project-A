import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { requireRoles } from '../middleware/auth.js';
import { requireKioskKey } from '../middleware/kioskKey.js';
import {
  claimAtKiosk, createCheckInPass, currentCheckIn, verifyAtKiosk,
} from '../services/attendanceService.js';
import { createChallenge } from '../services/faceChallenge.js';

const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) { next(err); }
};

// ── Kiosk (X-Kiosk-Key, no user session) ─────────────────────────────────────
export const kioskRouter = express.Router();

// The kiosk sends a frame only when it sees a face, then cools down; this cap
// is a safety net against a runaway client.
const kioskLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.KIOSK_RATE_LIMIT_MAX) || 60,
  keyGenerator: (req) => `kiosk:${ipKeyGenerator(req.ip)}`,
  message: { message: 'Too many attempts. Please wait a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Setup screen: is this key right?
kioskRouter.get('/ping', requireKioskKey, (_req, res) => res.json({ ok: true }));

// Liveness challenge for face registration (check-ins get theirs from /claim):
// -> { challenge_id, poses: e.g. ['left', 'straight', 'right'], expires_in, yaw_flip }
kioskRouter.post('/challenge', kioskLimiter, requireKioskKey, (_req, res) => res.json({ data: createChallenge() }));

// Step 1, who: { qr_text: 'PASS:<token>' } read from the app, or { user_id } typed.
//   -> { status: 'claimed', claim_id, user_id, course_name, challenge, attempts_left } | { status: 'already', ... }
kioskRouter.post('/claim', kioskLimiter, requireKioskKey, wrap(async (req, res) => {
  res.json({ data: await claimAtKiosk(req.body ?? {}) });
}));

// Step 2, face: { claim_id, challenge_id, frames: [one image per pose] }
//   -> { status: 'ok' | 'already' | 'rejected' | 'no_match', message, attempts_left?, challenge? }
kioskRouter.post('/verify', kioskLimiter, requireKioskKey, wrap(async (req, res) => {
  res.json({ data: await verifyAtKiosk(req.body ?? {}) });
}));

// ── App (logged-in student or teacher) ───────────────────────────────────────
export const attendanceRouter = express.Router();
const borrower = requireRoles('student', 'teacher');

// A personal check-in code to show the kiosk: { qr: 'PASS:<token>', expires_at, course_name }
attendanceRouter.post('/pass', borrower, wrap(async (req, res) => {
  res.status(201).json({ data: await createCheckInPass(req.session.user) });
}));

// The class open now and whether the person is checked in (polled while the code shows).
attendanceRouter.get('/current', borrower, wrap(async (req, res) => {
  res.json({ data: await currentCheckIn(req.session.user) });
}));
