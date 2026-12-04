import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createTestDatabase, seed, startFakeModel, startApp, KIOSK_KEY,
} from './helpers/testEnv.js';

let model;
let app;
let defaultLiveness;
const cookies = {};
const TZ = 'Asia/Bangkok';
const KIOSK = { 'X-Kiosk-Key': KIOSK_KEY };
const FRAME = Buffer.alloc(300, 7).toString('base64');
const FILES = { s1: `${crypto.randomUUID()}.jpg`, s2: `${crypto.randomUUID()}.jpg`, t1: `${crypto.randomUUID()}.jpg` };

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  defaultLiveness = model.faceLiveness;
  app = await startApp(model.url);
});

after(async () => {
  await app?.close();
  await model?.close();
});

beforeEach(async () => {
  await seed(app.pool);
  // The seed's all-day class starts at 00:00, so its check-in window is open until
  // 00:20; these tests give s2 its own class, so keep s2 out of that one.
  await app.pool.query("DELETE FROM timetable_user WHERE timetable_id = 1 AND user_id = 's2'");
  for (const [user, file] of Object.entries(FILES))
    await app.pool.query('INSERT INTO user_faces (user_id, file_name) VALUES ($1, $2)', [user, file]);
  matches(true);
  model.faceLiveness = defaultLiveness;
  for (const id of ['s1', 's2', 't1', 'admin']) cookies[id] ??= await app.login(id);
});

const q = (sql, params) => app.pool.query(sql, params).then((r) => r.rows);
const matches = (yes) => {
  model.faceVerify = () => ({ match: yes, distance: yes ? 0.2 : 0.7, threshold: 0.5 });
};
const pass = (who) => app.request('POST', '/api/attendance/pass', null, cookies[who]);
const current = async (who) => (await app.request('GET', '/api/attendance/current', null, cookies[who])).body.data;
const claim = (body, headers = KIOSK) => app.request('POST', '/api/kiosk/claim', body, null, headers);
const verify = (claimed, headers = KIOSK, challenge = claimed.challenge) => app.request('POST', '/api/kiosk/verify',
  { claim_id: claimed.claim_id, challenge_id: challenge.challenge_id, frames: challenge.poses.map(() => FRAME) },
  null, headers);
// The whole kiosk flow for `who`: app code -> kiosk claim -> face check.
const checkInByCode = async (who) => {
  const code = await pass(who);
  assert.equal(code.status, 201, JSON.stringify(code.body));
  const claimed = await claim({ qr_text: code.body.data.qr });
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  return { code: code.body.data, claimed: claimed.body.data, result: (await verify(claimed.body.data)).body.data };
};

// A class slot (course 1) starting `offset` minutes from now in lab time, with s2
// enrolled and t1 teaching. Returns null when it would cross midnight.
const slotStartingIn = async (offset) => {
  const [slot] = await q(
    `SELECT EXTRACT(DOW FROM l + make_interval(mins => $2))::int AS dow,
            (l + make_interval(mins => $2))::time AS starts,
            ((l + make_interval(mins => $2))::date = l::date
             AND (l + make_interval(mins => $2 + 60))::date = l::date) AS same_day
       FROM (SELECT NOW() AT TIME ZONE $1 AS l) x`, [TZ, offset]);
  if (!slot.same_day) return null;
  const [{ id }] = await q(
    `INSERT INTO timetable (course_id, day_of_week, start_time, end_time, teacher_id)
     VALUES (1, $1, $2, $2::time + INTERVAL '60 minutes', 't1') RETURNING id`, [slot.dow, slot.starts]);
  await q("INSERT INTO timetable_user (timetable_id, user_id) VALUES ($1, 's2')", [id]);
  return id;
};

describe('app check-in code', () => {
  test('only when a class is open, not yet checked in, with a registered face', async (t) => {
    if (!(await slotStartingIn(90))) return t.skip('near midnight in lab time');
    const closed = await pass('s2');
    assert.deepEqual([closed.status, closed.body.code], [409, 'no_class']);
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance_tokens'))[0].n, 0);
    assert.deepEqual(await current('s2'), { open: false, checked_in: false });
    assert.equal((await app.request('POST', '/api/attendance/pass')).status, 401);
  });

  test('the code carries only a random token; the server keeps its hash; 60 s', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    const res = await pass('s2');
    assert.equal(res.status, 201);
    const { qr, expires_at: expires } = res.body.data;
    assert.match(qr, /^PASS:[A-Za-z0-9_-]{43}$/);
    const [row] = await q('SELECT token_hash, user_id FROM attendance_tokens');
    assert.equal(row.token_hash, crypto.createHash('sha256').update(qr.slice(5)).digest('hex'));
    assert.equal(row.user_id, 's2');
    const seconds = (new Date(expires) - Date.now()) / 1000;
    assert.ok(seconds > 50 && seconds <= 61, `expires in ~60 s, got ${seconds}`);
  });

  test('no registered face: told to register first', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    await q("DELETE FROM user_faces WHERE user_id = 's2'");
    const res = await pass('s2');
    assert.deepEqual([res.status, res.body.code], [409, 'no_face']);
  });
});

describe('check-in window (10 min before to 20 min after the start)', () => {
  for (const [offset, open] of [[5, true], [-15, true], [15, false], [-25, false]]) {
    test(`a class starting ${offset > 0 ? `in ${offset}` : `${-offset} min ago`}: ${open ? 'open' : 'closed'}`, async (t) => {
      if (!(await slotStartingIn(offset))) return t.skip('near midnight in lab time');
      assert.equal((await pass('s2')).status, open ? 201 : 409);
      assert.equal((await claim({ user_id: 's2' })).status, open ? 200 : 409);
    });
  }
});

describe('kiosk: who, then face', () => {
  test('claim and verify need the kiosk key', async () => {
    assert.equal((await claim({ user_id: 's2' }, {})).status, 401);
    assert.equal((await claim({ user_id: 's2' }, { 'X-Kiosk-Key': 'wrong' })).status, 401);
    assert.equal((await app.request('POST', '/api/kiosk/verify', {})).status, 401);
  });

  test('app code: the face is checked against that account only, then attendance is recorded', async (t) => {
    const slot = await slotStartingIn(0);
    if (!slot) return t.skip('near midnight in lab time');
    const { claimed, result } = await checkInByCode('s2');
    assert.deepEqual([claimed.status, claimed.user_id, claimed.attempts_left], ['claimed', 's2', 3]);
    assert.deepEqual([...claimed.challenge.poses].sort(), ['left', 'right', 'straight']);
    assert.equal(model.lastBody.reference_file, FILES.s2, '1:1 with s2\'s face');
    assert.equal(model.lastBody.frames.length, 3);
    assert.equal(result.status, 'ok', JSON.stringify(result));
    const [row] = await q('SELECT user_id, timetable_id, session_date, kiosk_at FROM attendance');
    assert.equal(row.user_id, 's2');
    assert.equal(row.timetable_id, slot);
    assert.ok(row.session_date && row.kiosk_at);
    assert.equal((await q("SELECT COUNT(*)::int n FROM notifications WHERE user_id = 's2' AND type = 'attendance_recorded'"))[0].n, 1);
    assert.equal((await current('s2')).checked_in, true, 'the app sees it');
  });

  test('typed id works the same way', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    const claimed = (await claim({ user_id: ' s2 ' })).body.data;
    assert.equal(claimed.user_id, 's2');
    assert.equal((await verify(claimed)).body.data.status, 'ok');
  });

  test("the class's teacher can check in too", async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    const { result } = await checkInByCode('t1');
    assert.equal(result.status, 'ok');
  });

  test('typed ids without a face, unknown ids and ids with no class are refused', async (t) => {
    if (!(await slotStartingIn(90))) return t.skip('near midnight in lab time');
    assert.deepEqual([(await claim({ user_id: 'nobody' })).body.code], ['no_face']);
    const noClass = await claim({ user_id: 's2' });
    assert.deepEqual([noClass.status, noClass.body.code], [409, 'no_class']);
    assert.equal((await claim({})).status, 400);
  });

  test('bad, used and expired codes are refused', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    assert.equal((await claim({ qr_text: 'i:12' })).status, 400);
    assert.equal((await claim({ qr_text: `PASS:${crypto.randomBytes(32).toString('base64url')}` })).status, 404);
    const { code } = await checkInByCode('s2');
    assert.deepEqual([(await claim({ qr_text: code.qr })).body.code], ['used']);
    await q('DELETE FROM attendance');
    const fresh = (await pass('s2')).body.data;
    await q("UPDATE attendance_tokens SET expires_at = NOW() - INTERVAL '1 second' WHERE used_at IS NULL");
    assert.equal((await claim({ qr_text: fresh.qr })).status, 410);
  });

  test('a code is only used up by a successful face check', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    const code = (await pass('s2')).body.data;
    matches(false);
    await verify((await claim({ qr_text: code.qr })).body.data);
    assert.equal((await q('SELECT used_at FROM attendance_tokens'))[0].used_at, null);
    matches(true);
    assert.equal((await verify((await claim({ qr_text: code.qr })).body.data)).body.data.status, 'ok');
    assert.ok((await q('SELECT used_at FROM attendance_tokens'))[0].used_at);
  });

  test('one check-in per person per class session', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    await checkInByCode('s2');
    const again = await claim({ user_id: 's2' });
    assert.deepEqual([again.body.data.status, again.body.data.message], ['already', 'Already checked in.']);
    const code = await pass('s2');
    assert.deepEqual([code.status, code.body.code], [409, 'already']);
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance'))[0].n, 1);
  });
});

describe('failures and suspicious cases', () => {
  const alerts = () => q("SELECT title FROM notifications WHERE user_id = 'admin' AND type = 'face_alert' ORDER BY id");

  test('a face that does not match gets 3 tries, each with a new challenge', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matches(false);
    let claimed = (await claim({ user_id: 's2' })).body.data;
    let challenge = claimed.challenge;
    for (const left of [2, 1, 0]) {
      const result = (await verify(claimed, KIOSK, challenge)).body.data;
      assert.deepEqual([result.status, result.attempts_left], ['no_match', left]);
      assert.equal(Boolean(result.challenge), left > 0);
      challenge = result.challenge;
    }
    const after = await app.request('POST', '/api/kiosk/verify',
      { claim_id: claimed.claim_id, challenge_id: 'x', frames: [FRAME] }, null, KIOSK);
    assert.deepEqual([after.status, after.body.code], [400, 'claim_expired']);
    assert.equal((await q('SELECT COUNT(*)::int n FROM attendance'))[0].n, 0);
  });

  test('3 failed face checks in a row alert the admin once per streak', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matches(false);
    const tryOnce = async () => verify((await claim({ user_id: 's2' })).body.data);
    await tryOnce(); await tryOnce();
    assert.equal((await alerts()).length, 0);
    await tryOnce();
    assert.deepEqual((await alerts()).map((a) => a.title), ['Repeated failed face check-ins']);
    await tryOnce();
    assert.equal((await alerts()).length, 1, 'same streak, no repeat');
  });

  test('old failures (over 10 minutes) do not count towards a streak', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matches(false);
    const tryOnce = async () => verify((await claim({ user_id: 's2' })).body.data);
    await tryOnce(); await tryOnce();
    await q("UPDATE kiosk_events SET created_at = NOW() - INTERVAL '11 minutes'");
    await tryOnce();
    assert.equal((await alerts()).length, 0);
  });

  test('an anti-spoofing hit is rejected, counts as a try and alerts the admin', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    model.faceLiveness = () => ({ status: 422, body: { detail: { reason: 'spoof', message: 'This looks like a photo or a screen.', step: 0 } } });
    const result = (await verify((await claim({ user_id: 's2' })).body.data)).body.data;
    assert.deepEqual([result.status, result.reason, result.attempts_left], ['rejected', 'spoof', 2]);
    assert.deepEqual((await alerts()).map((a) => a.title), ['Possible spoofing at the kiosk']);
  });

  test('a wrong pose is a rejection that says which step, without an alert', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    model.faceLiveness = () => ({ status: 422, body: { detail: { reason: 'wrong_pose', message: 'Turn your head to your left when asked.', step: 2 } } });
    const result = (await verify((await claim({ user_id: 's2' })).body.data)).body.data;
    assert.deepEqual([result.status, result.reason, result.step], ['rejected', 'wrong_pose', 2]);
    assert.equal((await alerts()).length, 0);
  });

  test('a challenge cannot be reused', async (t) => {
    if (!(await slotStartingIn(0))) return t.skip('near midnight in lab time');
    matches(false);
    const claimed = (await claim({ user_id: 's2' })).body.data;
    await verify(claimed);
    const again = await verify(claimed);
    assert.deepEqual([again.status, again.body.code], [400, 'challenge_expired']);
  });
});
