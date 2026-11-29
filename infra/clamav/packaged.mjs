import { createHash } from 'node:crypto';
import { hashDatabase } from './database.mjs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readApprovedRelease, validateManifest } from './release.mjs';
import { scanClamd } from './instream.mjs';

function requireScanner(condition) {
  if (!condition) {
    throw new Error('Packaged scanner refused');
  }
}

async function verifyDatabase(directory, database) {
  const path = join(directory, database.file);
  const { sha256 } = await hashDatabase(path);
  requireScanner(sha256 === database.sha256);
}

// Keep the approved database files read-only in both containers after the chart copies them.
// Run clamd on loopback without reloading or updating those files.
export async function packagedScanner(settings) {
  const inputs = { ...settings };
  const started = Date.now();
  const manifest = await readApprovedRelease(inputs, started);
  validateManifest(manifest, Date.now());
  const imageDigest = inputs.image.slice(inputs.image.indexOf('@') + 1);
  const manifestDigest = `sha256:${inputs.approvedSha}`;
  const files = await readdir(inputs.databaseDirectory);
  requireScanner(files.length === manifest.databases.length);
  for (const database of manifest.databases) {
    await verifyDatabase(inputs.databaseDirectory, database);
  }
  const stopped = new AbortController();
  let previousTime = started;
  function fresh() {
    const now = Date.now();
    requireScanner(!stopped.signal.aborted && now >= previousTime);
    validateManifest(manifest, now);
    previousTime = now;
    return now;
  }
  async function scan(input) {
    fresh();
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
    const checked = fresh();
    const expires = Math.min(checked + 120000, Date.parse(manifest.databaseUpdatedAt) + 86400000);
    const checkedAt = new Date(checked);
    const expiresAt = new Date(expires);
    return { verdict, sha256, byteCount: bytes.length,
      imageDigest, manifestDigest,
      databaseUpdatedAt: manifest.databaseUpdatedAt,
      databases: structuredClone(manifest.databases),
      checkedAt: checkedAt.toISOString(), expiresAt: expiresAt.toISOString() };
  }
  function stop() {
    stopped.abort();
  }
  fresh();
  return { scan, stop, signal: stopped.signal, databaseUpdatedAt: manifest.databaseUpdatedAt };
}
