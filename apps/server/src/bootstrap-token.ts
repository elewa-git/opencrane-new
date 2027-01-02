/** @file Create and read the one-day token that lets the first owner claim a new installation. */
import { sha256Hex } from '@opencrane/events-digest';
import { randomBytes } from 'node:crypto';
import { mkdir, lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const recordSchema = z.object({ silo: z.string().min(1), hash: z.string().regex(/^[a-f0-9]{64}$/u),
  expiresAt: z.iso.datetime() }).strict();

async function privateDirectory(path: string) {
  if (!isAbsolute(path) || resolve(path).startsWith(`${resolve(import.meta.dirname, '../../..')}/`)) {
    throw new Error('Use an absolute BOOTSTRAP_TOKEN_FILE outside the repository');
  }
  const directory = await lstat(dirname(path));
  if (!directory.isDirectory() || (directory.mode & 0o777) !== 0o700 || directory.uid !== process.getuid?.()) {
    throw new Error('The bootstrap directory must be owned by this account with mode 700');
  }
}

/** Installation credentials are local secret material, never business state. */
export async function readBootstrapToken(path: string) {
  await privateDirectory(path);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || (info.mode & 0o777) !== 0o600 || info.uid !== process.getuid?.() || info.size > 1024) {
      throw new Error('The bootstrap file must be private and owned by this account');
    }
    return recordSchema.parse(JSON.parse(await file.readFile('utf8')) as unknown);
  } finally { await file.close(); }
}

/**
 * Save only a hash of a new token in a private file, then return the token to show once.
 * This fails if the file already exists, so an earlier token is never replaced.
 */
export async function createBootstrapToken(tokenFile: string, silo: string) {
  const directoryOptions = { recursive: true, mode: 0o700 };
  await mkdir(dirname(tokenFile), directoryOptions);
  await privateDirectory(tokenFile);
  const tokenBytes = randomBytes(32);
  const token = tokenBytes.toString('base64url');
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
  const file = await open(tokenFile, flags, 0o600);
  try {
    const expiry = new Date(Date.now() + 86_400_000);
    const expiresAt = expiry.toISOString();
    const record = { silo, hash: sha256Hex(token), expiresAt };
    // Save and sync only the hash before showing the token, so a crash cannot lose its record.
    const recordText = JSON.stringify(record);
    await file.writeFile(recordText);
    await file.sync();
  } finally {
    await file.close();
  }
  return token;
}

async function installToken() {
  const path = process.env['BOOTSTRAP_TOKEN_FILE'];
  const silo = process.env['SILO_ID']?.trim();
  if (!path || !silo || process.argv.length !== 2) {
    throw new Error('Set BOOTSTRAP_TOKEN_FILE and SILO_ID; no arguments are accepted');
  }
  const token = await createBootstrapToken(path, silo);
  process.stdout.write(`${token}\n`);
}

function refusedTokenGeneration() {
  process.stderr.write('Bootstrap token generation refused. '
    + 'Check the private path, silo and existing file.\n');
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await installToken().catch(refusedTokenGeneration);
}
