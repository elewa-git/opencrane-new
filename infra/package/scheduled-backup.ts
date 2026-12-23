import { hashBackupBytes, privateDirectory } from './backup-bytes.ts';
import { mkdir, open, readdir, rename, rm, writeFile }
  from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { descriptorSchema } from './event-backup.ts';
import { readPrivateFile } from './event-restore.ts';
import { pilotFileDetailsSchema } from './pilot-file-inventory.ts';
import { maximumMemberKeyArchiveBytes, MemberKeysUnavailable } from './pilot-member-keys.ts';

export const maximumManifestBytes = 1024 * 1024;
const partNames = ['events', 'database', 'files', 'member-keys'] as const;
const identifier = descriptorSchema.shape.attempt;
const integer = descriptorSchema.shape.lastSequence;
const pointSchema = z.object({
  sequence: integer, lsn: z.string().regex(/^[A-F0-9]+\/[A-F0-9]+$/u),
  checkpoints: z.record(z.string(), integer),
}).strict();
const partSchema = z.object({
  backupId: identifier, sequence: integer, path: z.enum(partNames),
  byteCount: integer, sha256: descriptorSchema.shape.sha256,
  startedAt: z.iso.datetime(), finishedAt: z.iso.datetime(),
  details: z.record(z.string(), z.json()),
}).strict();
export const manifestSchema = z.object({
  version: z.literal(1), id: identifier, silo: identifier, point: pointSchema,
  startedAt: z.iso.datetime(), stoppedAt: z.iso.datetime(), completedAt: z.iso.datetime(),
  images: z.record(z.string(), z.string()), chartVersion: z.literal('0.1.0'),
  parts: z.object({ events: partSchema, database: partSchema, files: partSchema,
    'member-keys': partSchema.optional() }).strict(),
}).strict();
export type BackupPoint = z.infer<typeof pointSchema>;
export type BackupSource = {
  pause(): Promise<BackupPoint>;
  verify(): Promise<BackupPoint>;
  resume(): Promise<void>;
  parts: Record<typeof partNames[number], CapturePart>;
};
type CapturePart = (destination: string) => Promise<z.infer<typeof partSchema>['details']>;
export type ScheduledBackupOptions = {
  directory: string; id: string; silo: string; images: Record<string, string>;
  providerMode?: boolean;
};

export function readBackupPart(directory: string, name: typeof partNames[number]) {
  const memberKeys = name === 'member-keys';
  const limit = memberKeys ? maximumMemberKeyArchiveBytes : 128 * 1024 * 1024;
  try {
    return readPrivateFile(join(directory, name), limit);
  } catch (cause) {
    if (memberKeys) {
      throw new MemberKeysUnavailable(cause);
    }
    throw cause;
  }
}

function fingerprint(directory: string, name: typeof partNames[number]) {
  const bytes = readBackupPart(directory, name);
  return { byteCount: bytes.length, sha256: hashBackupBytes(bytes) };
}

function drained(point: BackupPoint) {
  for (const [name, position] of Object.entries(point.checkpoints)) {
    if (position > point.sequence || (name !== 'dispatcher' && position !== point.sequence)) {
      throw new Error('Read table position differs');
    }
  }
}

async function resume(source: BackupSource, lock: Awaited<ReturnType<typeof open>>) {
  try {
    await source.resume();
  } catch {
    let reason = 'resume';
    try {
      await lock.writeFile('\nresume_failed\n');
      await lock.sync();
    } catch {
      reason = 'resume_marker';
    }
    // Keep both failure stages without exposing dependency output or credentials.
    const cause = { kind: 'scheduled_backup', reason };
    throw new Error('Maintenance remains active; services could not restart', { cause });
  }
}

async function captureParts(source: BackupSource, directory: string, id: string, sequence: number) {
  const parts: Partial<z.infer<typeof manifestSchema>['parts']> = {};
  for (const name of partNames) {
    const capture = source.parts[name];
    const startedAt = new Date().toISOString();
    const path = join(directory, name);
    const details = await capture(path);
    const file = await open(path, 'r');
    try {
      await file.sync();
    } finally {
      await file.close();
    }
    const bytes = fingerprint(directory, name);
    parts[name] = { backupId: id, sequence, path: name, ...bytes, details,
      startedAt, finishedAt: new Date().toISOString() };
  }
  return parts;
}

/** Publish only after all writers stayed stopped and every part was checked. */
export async function captureScheduledBackup(options: ScheduledBackupOptions, source: BackupSource) {
  identifier.parse(options.id);
  identifier.parse(options.silo);
  await privateDirectory(options.directory);
  const lock = await open(join(options.directory, '.lock'), 'wx', 0o600);
  const temporary = join(options.directory, `.${options.id}`);
  let stage = 'prepare';
  let paused = false;
  let owned = false;
  let resumed = true;
  try {
    const startedAt = new Date().toISOString();
    await lock.writeFile(JSON.stringify({ backupId: options.id, startedAt }));
    await lock.sync();
    await mkdir(temporary, { mode: 0o700 });
    owned = true;
    stage = 'pause';
    paused = true;
    const point = pointSchema.parse(await source.pause());
    drained(point);
    const stoppedAt = new Date().toISOString();
    if (!isDeepStrictEqual(point, await source.verify())) throw new Error('Point moved');
    stage = 'parts';
    const parts = await captureParts(source, temporary, options.id, point.sequence);
    stage = 'verify';
    if (!isDeepStrictEqual(point, await source.verify())) throw new Error('Point moved');
    stage = 'resume';
    paused = false;
    // Retain the lock until restart succeeds, even if recording its failure also fails.
    resumed = false;
    await resume(source, lock);
    resumed = true;
    const manifestValue = { version: 1, id: options.id, silo: options.silo,
      point, parts, startedAt, stoppedAt, completedAt: new Date().toISOString(),
      images: options.images, chartVersion: '0.1.0' };
    const manifest = manifestSchema.parse(manifestValue);
    stage = 'manifest_inventory';
    pilotFileDetailsSchema.parse(manifest.parts.files.details);
    stage = 'manifest_size';
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
    if (manifestBytes.length > maximumManifestBytes) throw new Error('Manifest size refused');
    stage = 'publish';
    await writeFile(join(temporary, 'manifest.json'), manifestBytes,
      { mode: 0o600, flag: 'wx', flush: true });
    await rename(temporary, join(options.directory, options.id));
    return manifest;
  } catch (error) {
    if (!resumed) throw error;
    // Dependency output may contain credentials or file content. Keep only the failed stage.
    const reason = error instanceof MemberKeysUnavailable ? 'member_keys_unavailable' : stage;
    const cause = { kind: 'scheduled_backup', reason };
    // eslint-disable-next-line preserve-caught-error -- Withhold credential-bearing dependency output.
    throw new Error('Scheduled backup failed', { cause });
  } finally {
    try {
      if (paused) {
        resumed = false;
        await resume(source, lock);
        resumed = true;
      }
    } finally {
      await lock.close();
      if (resumed) {
        if (owned) await rm(temporary, { recursive: true, force: true });
        await rm(join(options.directory, '.lock'));
      }
    }
  }
}

export async function showBackup(directory: string, id: string) {
  identifier.parse(id);
  await privateDirectory(directory);
  const backup = join(directory, id);
  await privateDirectory(backup);
  const bytes = readPrivateFile(join(backup, 'manifest.json'), maximumManifestBytes);
  const manifest = manifestSchema.parse(JSON.parse(bytes.toString('utf8')));
  pilotFileDetailsSchema.parse(manifest.parts.files.details);
  if (manifest.id !== id) {
    throw new Error('Backup identity differs');
  }
  drained(manifest.point);
  for (const name of partNames) {
    const part = manifest.parts[name];
    if (!part) {
      continue;
    }
    const actual = fingerprint(backup, name);
    if (part.backupId !== id || part.sequence !== manifest.point.sequence ||
        part.path !== name || actual.byteCount !== part.byteCount || actual.sha256 !== part.sha256) {
      throw new Error('Backup bytes differ');
    }
  }
  return manifest;
}

export async function listBackups(directory: string) {
  await privateDirectory(directory);
  const names = await readdir(directory);
  names.sort();
  const backups = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    backups.push(await showBackup(directory, name));
  }
  return backups;
}
