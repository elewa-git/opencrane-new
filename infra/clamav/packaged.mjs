import { createHash } from 'node:crypto';
import { hashDatabase } from './database.mjs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readReleaseEvidence } from './release.mjs';
import { scanClamd } from './instream.mjs';

/** Keep details of failed file and clock checks inside the scanner. */
function requireScanner(condition) {
  if (!condition) {
    throw new Error('Packaged scanner refused');
  }
}

/** Match each mounted file to the bytes in the approved release. */
async function verifyDatabase(directory, database) {
  const path = join(directory, database.file);
  const { sha256 } = await hashDatabase(path);
  requireScanner(sha256 === database.sha256);
}

/** Scan with the installed read-only databases until a reviewed update replaces them. */
export async function packagedScanner(settings) {
  const inputs = { ...settings };
  const started = Date.now();
  const manifest = await readReleaseEvidence(inputs, started);
  const imageDigest = inputs.image.slice(inputs.image.indexOf('@') + 1);
  const manifestDigest = `sha256:${inputs.approvedSha}`;
  const files = await readdir(inputs.databaseDirectory);
  requireScanner(files.length === manifest.databases.length);
  for (const database of manifest.databases) {
    await verifyDatabase(inputs.databaseDirectory, database);
  }
  const stopped = new AbortController();
  let previousTime = started;
  /** Reject clock rollback without treating a delayed refresh as a failed scan. */
  function currentTime() {
    const now = Date.now();
    requireScanner(!stopped.signal.aborted && now >= previousTime);
    previousTime = now;
    return now;
  }
  /** Bind the result to the checked bytes and retain the original list date. */
  async function scan(input) {
    currentTime();
    requireScanner(Buffer.isBuffer(input.bytes) && input.bytes.length <= 20 * 1024 * 1024);
    const bytes = Buffer.from(input.bytes);
    const hash = createHash('sha256');
    hash.update(bytes);
    const sha256 = hash.digest('hex');
    requireScanner(bytes.length === input.byteCount && sha256 === input.sha256);
    const signal = AbortSignal.any([stopped.signal, input.signal, AbortSignal.timeout(60000)]);
    const connection = { host: '127.0.0.1', port: 3310 };
    const verdict = await scanClamd(bytes, connection, signal);
    signal.throwIfAborted();
    const checked = currentTime();
    const checkedAt = new Date(checked);
    const expiresAt = new Date(checked + 120000);
    return { verdict, sha256, byteCount: bytes.length,
      imageDigest, manifestDigest,
      databaseUpdatedAt: manifest.databaseUpdatedAt,
      databases: structuredClone(manifest.databases),
      checkedAt: checkedAt.toISOString(), expiresAt: expiresAt.toISOString() };
  }
  /** Cancel pending transfers when the service shuts down. */
  function stop() {
    stopped.abort();
  }
  currentTime();
  return { scan, stop, signal: stopped.signal, databaseUpdatedAt: manifest.databaseUpdatedAt };
}
