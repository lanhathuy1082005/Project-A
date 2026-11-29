import 'dotenv/config';
import https      from 'https';
import http       from 'http';
import fs         from 'fs';

import app, { allowedOrigins } from './app.js';
import { pruneOrphanFaceFiles } from './services/faceStorage.js';
import { syncMockClasses } from './services/classSync.js';
import { startNotificationJob } from './services/notificationJob.js';
import { pruneUnattachedPdfs } from './services/requestFiles.js';
import { pruneAttendanceTokens } from './services/attendanceService.js';

const PORT = process.env.PORT || 3000;

// Classes (with their teacher and students) from the directory.
syncMockClasses()
  .then((count) => console.log(`  Synced ${count} class slot(s) from the directory`))
  .catch((error) => console.error('Class sync failed:', error.message));

// Overdue / due soon / class soon notifications, every minute.
startNotificationJob();

// Request PDFs uploaded but never attached, older than a day.
pruneUnattachedPdfs().catch((error) => console.error('PDF sweep failed:', error.message));
pruneAttendanceTokens().catch((error) => console.error('Token sweep failed:', error.message));

// Face files whose account is gone, and stale temp captures.
pruneOrphanFaceFiles()
  .then((removed) => { if (removed) console.log(`  Removed ${removed} orphaned face file(s)`); })
  .catch((error) => console.error('Face storage sweep failed:', error.message));

// ─── Server: HTTPS if cert exists, HTTP fallback ──────────────────────────────────
const keyPath  = process.env.SSL_KEY_PATH;
const certPath = process.env.SSL_CERT_PATH;

const useHttps = keyPath && certPath && fs.existsSync(keyPath) && fs.existsSync(certPath);

if (useHttps) {
  const sslOptions = {
    key:  fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
  https.createServer(sslOptions, app).listen(PORT, '0.0.0.0', () => {
    console.log(`  HTTPS server running on port ${PORT}`);
    console.log(`    Allowed origins: ${allowedOrigins.join(', ')}`);
  });
} else {
  http.createServer(app).listen(PORT, '0.0.0.0', () => {
    console.log(`  HTTP server running on port ${PORT}`);
    console.log(`    Tip: add SSL_KEY_PATH / SSL_CERT_PATH to .env for HTTPS`);
    console.log(`    Allowed origins: ${allowedOrigins.join(', ')}`);
  });
}
