import bcrypt from 'bcrypt';
import fs from 'fs';
import crypto from 'crypto';
import { getUserByUserId, createUser, createAttendanceRecord, getValidTimetableForUser } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { getMockUser } from './mockDirectory.js';
import { pool } from '../config/db.js';
import { formatLabTime, notify } from './notifications.js';
import { postFace, requireGoodFace } from './faceClient.js';
import { saveTempCapture, discardTempCapture, getUserFace, hasUserFace,
         storeUserFace } from './faceStorage.js';

const SALT_ROUNDS = 10;


export const loginUserService = async (id, password) => {
  let user = await getUserByUserId(id);

  if (!user) {
    const known = await getMockUser(id);
    if (!known) throw new AppError('Account does not exist or wrong password', 401);
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    user = await createUser(known.id, hash, known.role);
  } else {
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) throw new AppError('Account does not exist or wrong password', 401);
  }

  return { id: user.id, role: user.role };
};

// ── In-memory token store ────────────────────────────────────────────────────
const faceImages = new Map();

const MAX_FACE_IMAGE_BYTES = 8 * 1024 * 1024;

const saveImage = async (dataUrl) => {
  const match = typeof dataUrl === 'string'
    && /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new AppError('Face capture must be a JPEG, PNG or WebP image', 400);
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) throw new AppError('Face capture is empty', 400);
  if (buffer.length > MAX_FACE_IMAGE_BYTES) throw new AppError('Face capture is too large', 413);
  return saveTempCapture(buffer);
};

// Remove expired temp files; always clean up map entry even if file is already gone
const cleanup = async () => {
  const now = Date.now();
  for (const [key, entry] of faceImages) {
    if (entry.expiresAt < now) {
      await discardTempCapture(entry.imagePath);
      faceImages.delete(key);
    }
  }
};

// ── Pre-scan student ID check ────────────────────────────────────────────────
// Validates the student ID exists (DB or truth list), then checks face file state.
// Returns the resolved student id so the controller can echo it back to the UI.
export const checkStudentForFaceScan = async (id, mode) => {
  // Validate the student exists in our system
  const dbUser = await getUserByUserId(id);

  if (!dbUser) {
    throw new AppError('Student ID not found', 404);
  }

  const resolvedId = dbUser.id;
  const faceExists = await hasUserFace(resolvedId);

  if (mode === 'face-registration' && faceExists) {
    throw new AppError('Face already registered for this account', 409);
  }
  if (mode === 'attendance-check' && !faceExists) {
    throw new AppError(
      'No face registered for this account yet. Please register at the kiosk first.',
      404
    );
  }

  return { id: resolvedId };
};

// ── Capture: save temp image, return token ───────────────────────────────────
export const captureFace = async (dataUrl) => {
  await cleanup();
  console.log('[CaptureFace] Saving image...');
  const imagePath = await saveImage(dataUrl);
  const token = crypto.randomUUID();
  faceImages.set(token, { imagePath, expiresAt: Date.now() + 2 * 60 * 1000 });
  console.log(`[CaptureFace] Token: ${token}, path: ${imagePath}`);
  return token;
};

// ── Registration: rename temp image to {id}.jpg ──────────────────────────────
export const consumeTokenForFaceRegistration = async (id, token) => {
  await cleanup();

  const entry = faceImages.get(token);
  if (!entry) throw new AppError('Invalid or expired face token', 400);

  // Exactly one real face of a usable size, or the capture is discarded.
  try {
    const imageB64 = (await fs.promises.readFile(entry.imagePath)).toString('base64');
    await requireGoodFace(imageB64);
  } catch (error) {
    if (error.statusCode === 422) {
      await discardTempCapture(entry.imagePath);
      faceImages.delete(token);
    }
    throw error;
  }

  // Stored under a server-generated name and recorded in user_faces.
  await storeUserFace(id, entry.imagePath);
  faceImages.delete(token);
  console.log(`[FaceRegistration] Saved face for user=${id}`);
};

// ── Attendance check: verify face then record attendance ─────────────────────
export const consumeTokenForAttendanceCheck = async (id, token) => {
  console.log(`[AttendanceCheck] Starting for user=${id}`);
  await cleanup();

  const entry = faceImages.get(token);
  if (!entry) throw new AppError('Invalid or expired face token', 400);

  let imageB64;
  try {
    const buf = await fs.promises.readFile(entry.imagePath);
    imageB64 = buf.toString('base64');
  } catch {
    throw new AppError('Failed to read captured face image', 500);
  }

  // Clean up temp file immediately after reading into memory
  await discardTempCapture(entry.imagePath);
  faceImages.delete(token);

  const face = await getUserFace(id);
  if (!face) throw new AppError('No face is registered for this account', 404);

  // 422 (no face, several faces, too small, spoof) comes back with a user message.
  const faceResult = await postFace('/face/verify', {
    user_id: id, reference_file: face.fileName, image_b64: imageB64,
  });

  if (!faceResult.verified) {
    throw new AppError(`Face does not match — please try again. (distance: ${faceResult.distance})`, 401);
  }

  const timetable = await getValidTimetableForUser(id);
  if (!timetable) throw new AppError('No active class found for current time', 400);

  const client = await pool.connect();
  let record;
  try {
    await client.query('BEGIN');
    record = await createAttendanceRecord(id, timetable.id, client);
    await notify(client, [id], {
      type: 'attendance_recorded', title: 'Attendance recorded',
      body: `Checked in at ${formatLabTime(record.checked_in_at)}.`,
      data: { attendance_id: record.id, timetable_id: timetable.id },
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  console.log(`[AttendanceCheck] Record created:`, record);
  return record;
};
