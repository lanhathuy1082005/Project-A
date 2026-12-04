// Class attendance at the kiosk, in two steps: the person says who they are, then
// their face is checked against that one account (1:1, never a search of everyone).
//
//   1. Who: the app shows a personal check-in code (PASS:<token>, from
//      createCheckInPass) that the kiosk camera reads, or the person types their id.
//      claimAtKiosk checks there is a class open for them and returns a liveness
//      challenge (faceChallenge.js).
//   2. Face: verifyAtKiosk sends the challenge frames and the person's registered
//      face to the face service; on a match it writes the `attendance` row there and
//      then (one per person, class and date). Up to MAX_ATTEMPTS tries per claim.
//
// Window (lab time): ATTENDANCE_OPEN_BEFORE_MIN (10) minutes before the class
// starts until ATTENDANCE_OPEN_AFTER_MIN (20) minutes after it starts.
// Codes: random 32 bytes, only their SHA-256 stored, ATTENDANCE_TOKEN_SECONDS (60), single use.
// Alerts to admins: 3+ failed face checks in a row within 10 minutes (once per
// streak), and every anti-spoofing hit.
import crypto from 'crypto';
import { pool } from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { labTimeZone } from './borrowRules.js';
import { postFace } from './faceClient.js';
import { createChallenge, readFrames, takeChallenge } from './faceChallenge.js';
import { getUserFace } from './faceStorage.js';
import { adminIds, formatLabTime, notify } from './notifications.js';

const minutes = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const openBefore = () => minutes('ATTENDANCE_OPEN_BEFORE_MIN', 10);
const openAfter = () => minutes('ATTENDANCE_OPEN_AFTER_MIN', 20);
const tokenSeconds = () => minutes('ATTENDANCE_TOKEN_SECONDS', 60) || 60;
const FAIL_STREAK = 3;
const FAIL_WINDOW_MIN = 10;
const PASS_PATTERN = /^PASS:([A-Za-z0-9_-]{43})$/;
const CLAIM_SECONDS = 120;
export const MAX_ATTEMPTS = 3;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// The class slot (if any) whose check-in window is open now for this person,
// as a student enrolled in it or as its teacher.
export const findOpenSession = async (db, userId) => {
  const { rows } = await db.query(
    `WITH now_local AS (SELECT NOW() AT TIME ZONE $2 AS ts)
     SELECT t.id AS timetable_id, c.name AS course_name, t.start_time, t.end_time,
            (SELECT ts FROM now_local)::date AS session_date
       FROM timetable t
       JOIN courses c ON c.id = t.course_id
      WHERE (t.teacher_id = $1
             OR EXISTS (SELECT 1 FROM timetable_user tu WHERE tu.timetable_id = t.id AND tu.user_id = $1))
        AND t.day_of_week = EXTRACT(DOW FROM (SELECT ts FROM now_local))
        -- timestamps, not times of day: "10 min before 00:05" must not wrap to 23:55
        AND (SELECT ts FROM now_local)
              BETWEEN (SELECT ts FROM now_local)::date + t.start_time - make_interval(mins => $3)
                  AND (SELECT ts FROM now_local)::date + t.start_time + make_interval(mins => $4)
      ORDER BY t.start_time
      LIMIT 1`,
    [userId, labTimeZone(), openBefore(), openAfter()],
  );
  return rows[0] ?? null;
};

const alreadyCheckedIn = async (db, userId, session) => {
  const { rows } = await db.query(
    'SELECT 1 FROM attendance WHERE user_id = $1 AND timetable_id = $2 AND session_date = $3',
    [userId, session.timetable_id, session.session_date],
  );
  return Boolean(rows[0]);
};

const recordEvent = (db, kind, userId = null) =>
  db.query('INSERT INTO kiosk_events (kind, user_id) VALUES ($1, $2)', [kind, userId]);

// After a failure: if the last FAIL_STREAK events are all failures within the
// window, alert admins once for this streak (keyed by the streak's first event).
const alertOnFailStreak = async (db) => {
  const { rows } = await db.query(
    `SELECT id, kind FROM kiosk_events
      WHERE created_at > NOW() - make_interval(mins => $1)
      ORDER BY id DESC LIMIT 50`,
    [FAIL_WINDOW_MIN],
  );
  const streak = [];
  for (const row of rows) {
    if (row.kind === 'identified') break;
    streak.push(row);
  }
  if (streak.length < FAIL_STREAK) return 0;
  const first = streak[streak.length - 1];
  return notify(db, await adminIds(db), {
    type: 'face_alert',
    title: 'Repeated failed face check-ins',
    body: `${streak.length} face checks in a row did not match the account at the kiosk in the last ${FAIL_WINDOW_MIN} minutes.`,
    data: { failures: streak.length, since_event_id: first.id },
    dedupeKey: `face_fail_streak:${first.id}`,
  });
};

const alertSpoof = async (db) => {
  const { rows } = await db.query("SELECT id FROM kiosk_events WHERE kind = 'spoof' ORDER BY id DESC LIMIT 1");
  return notify(db, await adminIds(db), {
    type: 'face_alert',
    title: 'Possible spoofing at the kiosk',
    body: `A photo or screen was shown to the attendance kiosk at ${formatLabTime(new Date())}.`,
    data: { kiosk_event_id: rows[0]?.id },
    dedupeKey: `face_spoof:${rows[0]?.id}`,
  });
};

const sessionInfo = (session) => ({
  course_name: session.course_name,
  start_time: String(session.start_time).slice(0, 5),
});

// ── App: the personal check-in code ─────────────────────────────────────────
// Only for someone with a class open now, not yet checked in, with a registered face.
export const createCheckInPass = async (user) => {
  const session = await findOpenSession(pool, user.id);
  if (!session) throw new AppError('No class check-in is open for you right now.', 409, 'no_class');
  if (await alreadyCheckedIn(pool, user.id, session))
    throw new AppError(`You are already checked in to ${session.course_name}.`, 409, 'already');
  if (!(await getUserFace(user.id)))
    throw new AppError('Register your face at the lab first (face registration page).', 409, 'no_face');

  const token = crypto.randomBytes(32).toString('base64url');
  const { rows } = await pool.query(
    `INSERT INTO attendance_tokens (token_hash, user_id, timetable_id, session_date, expires_at)
     VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5))
     RETURNING expires_at`,
    [sha256(token), user.id, session.timetable_id, session.session_date, tokenSeconds()],
  );
  return { qr: `PASS:${token}`, expires_at: rows[0].expires_at, ...sessionInfo(session) };
};

// App: is the person checked in to the class open now? (polled while the code shows)
export const currentCheckIn = async (user) => {
  const session = await findOpenSession(pool, user.id);
  if (!session) return { open: false, checked_in: false };
  const { rows } = await pool.query(
    `SELECT checked_in_at FROM attendance WHERE user_id = $1 AND timetable_id = $2 AND session_date = $3`,
    [user.id, session.timetable_id, session.session_date],
  );
  return {
    open: true, ...sessionInfo(session),
    checked_in: Boolean(rows[0]), checked_in_at: rows[0]?.checked_in_at ?? null,
  };
};

// ── Kiosk step 1: who is checking in? ────────────────────────────────────────
const claims = new Map(); // claim_id -> { userId, session, fileName, tokenId, attempts, expiresAt }

const pruneClaims = () => {
  const now = Date.now();
  for (const [id, claim] of claims) if (claim.expiresAt <= now) claims.delete(id);
};

const NO_FACE = 'No face is registered for this id. Register at the face registration page first.';

// { qr_text: 'PASS:...' } from the app, or { user_id } typed on the kiosk.
// -> { status: 'claimed', claim_id, user_id, course_name, start_time, challenge } or
//    { status: 'already', user_id, course_name } (nothing to do).
export const claimAtKiosk = async ({ qr_text, user_id } = {}) => {
  pruneClaims();
  let userId;
  let session;
  let tokenId = null;
  if (typeof qr_text === 'string' && qr_text.trim()) {
    const match = PASS_PATTERN.exec(qr_text.trim());
    if (!match) throw new AppError('That is not a check-in code. Open Check in in the app.', 400, 'bad_code');
    const { rows } = await pool.query(
      `SELECT t.id, t.user_id, t.timetable_id, t.session_date, t.used_at, (t.expires_at <= NOW()) AS expired,
              tt.start_time, c.name AS course_name
         FROM attendance_tokens t
         JOIN timetable tt ON tt.id = t.timetable_id
         JOIN courses c ON c.id = tt.course_id
        WHERE t.token_hash = $1`,
      [sha256(match[1])],
    );
    const token = rows[0];
    if (!token) throw new AppError('This check-in code is not valid.', 404, 'bad_code');
    if (token.used_at) throw new AppError('This check-in code was already used.', 409, 'used');
    if (token.expired) throw new AppError('This check-in code has expired. Make a new one in the app.', 410, 'expired');
    userId = token.user_id;
    session = token;
    tokenId = token.id;
  } else if (typeof user_id === 'string' && user_id.trim()) {
    userId = user_id.trim();
    session = await findOpenSession(pool, userId);
    if (!(await getUserFace(userId))) throw new AppError(NO_FACE, 404, 'no_face');
    if (!session) throw new AppError('No class check-in is open for this id right now.', 409, 'no_class');
  } else {
    throw new AppError('Show your check-in code or type your id.', 400);
  }

  const face = await getUserFace(userId);
  if (!face) throw new AppError(NO_FACE, 404, 'no_face');
  if (await alreadyCheckedIn(pool, userId, session))
    return { status: 'already', user_id: userId, ...sessionInfo(session), message: 'Already checked in.' };

  const claimId = crypto.randomUUID();
  claims.set(claimId, {
    userId, session, fileName: face.fileName, tokenId, attempts: 0,
    expiresAt: Date.now() + CLAIM_SECONDS * 1000,
  });
  return {
    status: 'claimed', claim_id: claimId, user_id: userId, ...sessionInfo(session),
    attempts_left: MAX_ATTEMPTS, challenge: createChallenge(),
  };
};

// ── Kiosk step 2: is it really them? ─────────────────────────────────────────
// { claim_id, challenge_id, frames } ->
//   { status: 'ok', user_id, course_name, checked_in_at }
//   { status: 'rejected' | 'no_match', message, attempts_left, challenge? }  (try again
//     with the new challenge while attempts_left > 0)
const RETRY = 'That face does not match this account. Look at the camera and try again.';

export const verifyAtKiosk = async ({ claim_id, challenge_id, frames } = {}) => {
  pruneClaims();
  const claim = typeof claim_id === 'string' ? claims.get(claim_id) : undefined;
  if (!claim) throw new AppError('This check-in timed out. Please start again.', 400, 'claim_expired');
  const poses = takeChallenge(challenge_id);
  const images = readFrames(frames, poses);

  const failed = (body) => {
    claim.attempts += 1;
    const attemptsLeft = MAX_ATTEMPTS - claim.attempts;
    if (attemptsLeft <= 0) claims.delete(claim_id);
    return {
      ...body, user_id: claim.userId, attempts_left: Math.max(0, attemptsLeft),
      ...(attemptsLeft > 0 ? { challenge: createChallenge() } : {}),
    };
  };

  let verify;
  try {
    verify = (await postFace('/face/liveness', { poses, frames: images, reference_file: claim.fileName })).verify;
  } catch (error) {
    if (error.statusCode !== 422) throw error; // face service down etc.
    if (error.reason === 'spoof') {
      await recordEvent(pool, 'spoof', claim.userId);
      await alertSpoof(pool);
    }
    // no face / several / too small / spoof / wrong pose / face changed
    return failed({ status: 'rejected', reason: error.reason ?? null, step: error.step ?? null, message: error.message });
  }
  if (!verify?.match) {
    await recordEvent(pool, 'no_match', claim.userId);
    await alertOnFailStreak(pool);
    return failed({ status: 'no_match', message: RETRY });
  }

  claims.delete(claim_id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await recordEvent(client, 'identified', claim.userId);
    if (claim.tokenId)
      await client.query('UPDATE attendance_tokens SET used_at = NOW() WHERE id = $1 AND used_at IS NULL', [claim.tokenId]);
    const { rows } = await client.query(
      `INSERT INTO attendance (user_id, timetable_id, session_date, kiosk_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, timetable_id, session_date) DO NOTHING
       RETURNING id, checked_in_at`,
      [claim.userId, claim.session.timetable_id, claim.session.session_date],
    );
    if (rows[0]) {
      await notify(client, [claim.userId], {
        type: 'attendance_recorded',
        title: `Attendance recorded: ${claim.session.course_name}`,
        body: `Checked in at ${formatLabTime(rows[0].checked_in_at)}.`,
        data: { attendance_id: rows[0].id, timetable_id: claim.session.timetable_id },
      });
    }
    await client.query('COMMIT');
    if (!rows[0]) return { status: 'already', user_id: claim.userId, ...sessionInfo(claim.session), message: 'Already checked in.' };
    return {
      status: 'ok', user_id: claim.userId, ...sessionInfo(claim.session),
      checked_in_at: rows[0].checked_in_at, message: `Checked in to ${claim.session.course_name}.`,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

// Old codes are useless after a minute; keep a day for debugging. Startup.
export const pruneAttendanceTokens = async () => {
  const { rowCount } = await pool.query(
    "DELETE FROM attendance_tokens WHERE expires_at < NOW() - INTERVAL '1 day'",
  );
  return rowCount;
};
