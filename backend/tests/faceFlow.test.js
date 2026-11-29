import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createTestDatabase, seed, startFakeModel, startApp, faceCheckResult, PNG_DATA_URL,
} from './helpers/testEnv.js';

let model;
let app;
let storage;
let adminCookie;
let studentCookie;

before(async () => {
  await createTestDatabase();
  model = await startFakeModel();
  app = await startApp(model.url);
  storage = await import('../services/faceStorage.js');
});

after(async () => {
  await app?.close();
  await model?.close();
});

beforeEach(async () => {
  await seed(app.pool);
  fs.rmSync(storage.faceStorageDir(), { recursive: true, force: true });
  model.faceCheck = () => faceCheckResult();
  model.faceVerify = () => ({ verified: true, distance: 0.21, threshold: 0.5 });
  adminCookie ??= await app.login('admin');
  studentCookie ??= await app.login('s1');
});

const capture = (dataUrl = PNG_DATA_URL) => app.request('POST', '/api/auth/face/capture', { dataUrl });
const submit = (user_id, faceToken, mode) =>
  app.request('POST', '/api/auth/face/verify', { user_id, faceToken, mode });
const register = async (userId = 's1') => {
  const token = (await capture()).body.token;
  return submit(userId, token, 'face-registration');
};
const listDir = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);
const storedFiles = () => listDir(storage.faceStorageDir()).filter((n) => n.endsWith('.jpg'));
const tempFiles = () => listDir(path.join(storage.faceStorageDir(), 'tmp'));

describe('face registration', () => {
  test('a good face is stored under a server-generated name and recorded', async () => {
    const res = await register();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(model.lastPath, '/face/check');
    const rows = (await app.pool.query('SELECT user_id, file_name FROM user_faces')).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, 's1');
    assert.match(rows[0].file_name, /^[0-9a-f-]{36}\.jpg$/);
    assert.deepEqual(storedFiles(), [rows[0].file_name]);
    assert.ok(!storedFiles().includes('s1.jpg'), 'never named after the user id');
    assert.deepEqual(tempFiles(), [], 'temp capture moved, not copied');
    const again = await app.request('POST', '/api/auth/face/check-student',
      { id: 's1', mode: 'face-registration' });
    assert.equal(again.status, 409);
  });

  test('a rejected face (no face, several, too small, spoof) is discarded with its message', async () => {
    for (const reason of ['no_face', 'multiple_faces', 'face_too_small', 'spoof']) {
      model.faceCheck = () => faceCheckResult(reason);
      const res = await register();
      assert.equal(res.status, 422, reason);
      assert.equal(res.body.message, `fake ${reason} message`);
    }
    assert.equal((await app.pool.query('SELECT COUNT(*)::int n FROM user_faces')).rows[0].n, 0);
    assert.deepEqual(storedFiles(), []);
    assert.deepEqual(tempFiles(), []);
  });

  test('capture only accepts image data URLs', async () => {
    assert.equal((await capture('data:text/plain;base64,aGVsbG8=')).status, 400);
    assert.equal((await capture('not a data url')).status, 400);
    assert.equal((await capture('data:image/png;base64,')).status, 400);
  });

  test('face service down is a 503, not a silent pass', async () => {
    const saved = process.env.FACE_API_URL;
    process.env.FACE_API_URL = 'http://127.0.0.1:9';
    try {
      const res = await register();
      assert.equal(res.status, 503);
    } finally {
      process.env.FACE_API_URL = saved;
    }
    assert.deepEqual(storedFiles(), []);
  });
});

describe('face verify', () => {
  test('sends the stored file name and passes the 422 message through', async () => {
    await register();
    const { file_name: fileName } = (await app.pool.query('SELECT file_name FROM user_faces')).rows[0];
    model.faceVerify = () => ({ status: 422, body: { detail: { reason: 'spoof', message: 'fake spoof message' } } });
    const res = await submit('s1', (await capture()).body.token, 'attendance-check');
    assert.equal(res.status, 422);
    assert.equal(res.body.message, 'fake spoof message');
    assert.equal(model.lastBody.reference_file, fileName);
    assert.deepEqual(tempFiles(), [], 'probe capture deleted after use');
  });

  test('a user without a registered face gets a 404', async () => {
    const res = await submit('s2', (await capture()).body.token, 'attendance-check');
    assert.equal(res.status, 404);
  });
});

describe('face images: admin-only access, deletion and sweep', () => {
  test('only admins can fetch a face image, and it is not cached', async () => {
    await register();
    const asAdmin = await fetch(`${app.base}/api/admin/users/s1/face`, { headers: { Cookie: adminCookie } });
    assert.equal(asAdmin.status, 200);
    assert.equal(asAdmin.headers.get('content-type'), 'image/png');
    assert.equal(asAdmin.headers.get('cache-control'), 'no-store');
    assert.ok((await asAdmin.arrayBuffer()).byteLength > 0);
    assert.equal((await app.request('GET', '/api/admin/users/s1/face', null, studentCookie)).status, 403);
    assert.equal((await app.request('GET', '/api/admin/users/s1/face')).status, 401);
    assert.equal((await app.request('GET', '/api/admin/users/s2/face', null, adminCookie)).status, 404);
  });

  test('re-registering replaces the old file', async () => {
    await register();
    const first = storedFiles();
    await register();
    const second = storedFiles();
    assert.equal(second.length, 1);
    assert.notDeepEqual(first, second);
  });

  test('deleteUserFaces removes the row and the file', async () => {
    await register();
    assert.equal(await storage.deleteUserFaces('s1'), 1);
    assert.deepEqual(storedFiles(), []);
    assert.equal((await app.pool.query('SELECT COUNT(*)::int n FROM user_faces')).rows[0].n, 0);
  });

  test('deleting the account in SQL leaves an orphan the startup sweep removes', async () => {
    await register();
    await app.pool.query("DELETE FROM timetable_user WHERE user_id = 's1'");
    await app.pool.query("DELETE FROM users WHERE id = 's1'");
    assert.equal((await app.pool.query('SELECT COUNT(*)::int n FROM user_faces')).rows[0].n, 0, 'row cascades');
    assert.equal(storedFiles().length, 1, 'file still on disk');
    fs.writeFileSync(path.join(storage.faceStorageDir(), `${crypto.randomUUID()}.jpg`), 'stray');
    fs.writeFileSync(path.join(storage.faceStorageDir(), 'keep-me.txt'), 'not ours');
    assert.equal(await storage.pruneOrphanFaceFiles(), 2);
    assert.deepEqual(storedFiles(), []);
    assert.ok(listDir(storage.faceStorageDir()).includes('keep-me.txt'), 'only touches our own file names');
    studentCookie = undefined; // s1 was deleted
  });
});
