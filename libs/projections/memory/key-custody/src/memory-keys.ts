/** @file Manage a separate key for each saved revision so forgetting it survives replay. */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, linkSync, openSync, readFileSync, renameSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { memoryWrittenIdentity, memoryRevisionIdentitySchema, type MemoryIdentity }
  from '@opencrane/events-memory-records';
import { sha256Hex, sha256HexOfJson } from '@opencrane/events-digest';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { memoryTextSchema } from '@opencrane/events-memory-text';

/** Name the key states that distinguish a forgotten revision from a storage failure. */
export const MemoryKeyStatus = {
  /** The store has no file for this revision. Refuse the request. */
  Missing: 'missing',
  /** The revision has a key of the expected size. */
  Available: 'available',
  /** A permanent marker has replaced the key. Leave this revision hidden. */
  Destroyed: 'destroyed',
} as const;

type KeyStatus = typeof MemoryKeyStatus[keyof typeof MemoryKeyStatus];
const fileAlreadyExists = 'EEXIST';
const permissionBits = 0o777;
const directoryMode = 0o700;
const keyFileMode = 0o600;
const storeUnavailable = 'Memory key store unavailable';
const destroyedKey = 'Memory key destroyed';
const algorithm = 'aes-256-gcm';
const keyBytes = 32;
const nonceBytes = 12;
const cipherOptions = { authTagLength: 16 } as const;
const ciphertextOffset = nonceBytes + cipherOptions.authTagLength;
const keyReferenceHexLength = 64;
const minimumEnvelopeBytes = ciphertextOffset + 1;
const maximumEnvelopeBytes = ciphertextOffset + 4096;
const scopeFields = { silo: true, scopeKind: true, ownerId: true } as const;
const scopeOwnership = memoryRevisionIdentitySchema.pick(scopeFields);

/**
 * Check the size of a proposed fact or correction before creating a key.
 * Replace these empty fields with the encrypted value before appending the event.
 */
export function memoryStoragePlaceholder(text: string)
{
  const storedSize = Buffer.byteLength(text) + ciphertextOffset;
  const padding = Buffer.alloc(storedSize);
  const ciphertext = padding.toString('base64');
  const keyId = `key:${'0'.repeat(keyReferenceHexLength)}`;
  return { ciphertext, keyId };
}

/** Derive the scope shared by the store and projection from the checked owner. */
export function memoryScopeId(silo: string, kind: MemoryIdentity['scopeKind'], ownerId: string)
{
  const ownership = { silo, scopeKind: kind, ownerId };
  scopeOwnership.parse(ownership);
  return sha256HexOfJson([silo, kind, ownerId]);
}

/** Check that the event names the scope belonging to this revision. Return null for old values. */
export function memoryIdentity(event: EventEnvelope): MemoryIdentity | null
{
  const identity = memoryWrittenIdentity(event);
  if (identity !== null) {
    binding(identity);
  }
  return identity;
}

/** Flush the directory entry after publishing or retiring a key. */
function syncPath(path: string): void
{
  const descriptor = openSync(path, 'r');
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

/** Bind the key to its silo, scope, owner, fact and revision. Reject a mismatched scope. */
function binding(identity: MemoryIdentity): Buffer
{
  const checked = memoryRevisionIdentitySchema.parse(identity);
  if (checked.scopeId !== memoryScopeId(checked.silo, checked.scopeKind, checked.ownerId)) {
    throw new Error('Memory scope identity mismatch');
  }
  const fields = [checked.silo, checked.scopeId, checked.scopeKind, checked.ownerId,
    checked.memoryId, checked.revision];
  return Buffer.from(JSON.stringify(fields));
}

/** Find the revision file without using owner names in the path. */
function reference(identity: MemoryIdentity): string
{
  return sha256Hex(binding(identity));
}

/** Refuse a lost volume or permissions that could expose the keys. */
function requireDirectory(directory: string): void
{
  let details: ReturnType<typeof statSync>;
  try {
    details = statSync(directory);
  } catch (cause) {
    if (!(cause instanceof Error))
      throw cause;
    const options = { cause };
    throw new Error(storeUnavailable, options);
  }
  if (!details.isDirectory()) {
    throw new Error(storeUnavailable);
  }
  if ((details.mode & permissionBits) !== directoryMode) {
    throw new Error('Memory key store requires mode 0700');
  }
}

/** Read an existing key or its permanent deletion marker. Reject damaged keys. */
function readKey(directory: string, identity: MemoryIdentity): Buffer | typeof MemoryKeyStatus.Destroyed
{
  const path = `${directory}/${reference(identity)}`;
  requireDirectory(directory);
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (cause) {
    if (!(cause instanceof Error))
      throw cause;
    const options = { cause };
    throw new Error(storeUnavailable, options);
  }
  if (bytes.length === 0) {
    return MemoryKeyStatus.Destroyed;
  }
  if (bytes.length !== keyBytes) {
    throw new Error('Memory key store damaged');
  }
  return bytes;
}

/** Publish one key or a deletion marker before releasing the temporary copy. */
function publishKey(
  directory: string,
  identity: MemoryIdentity,
  bytes: Buffer,
  remove: boolean,
): void
{
  const destination = `${directory}/${reference(identity)}`;
  requireDirectory(directory);
  // Keep one known temporary key name so deletion needs no directory scan.
  let temporary = `${destination}-pending`;
  if (remove) {
    temporary = `${destination}-deleting-${randomUUID()}`;
  }
  const descriptor = openSync(temporary, 'wx', keyFileMode);
  try {
    try {
      writeFileSync(descriptor, bytes);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    if (remove) {
      // Replace the key atomically with an empty permanent marker, including during provision.
      renameSync(temporary, destination);
    } else {
      try {
        linkSync(temporary, destination);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === fileAlreadyExists)) {
          throw error;
        }
      }
    }
    syncPath(directory);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Authenticate older text too so the projection can quarantine text refused by current rules. */
function readText(key: Buffer, identity: MemoryIdentity, encoded: string): string
{
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < minimumEnvelopeBytes || bytes.length > maximumEnvelopeBytes) {
    throw new Error('Invalid memory ciphertext size');
  }
  const nonce = bytes.subarray(0, nonceBytes);
  const decipher = createDecipheriv(algorithm, key, nonce, cipherOptions);
  decipher.setAAD(binding(identity));
  const tag = bytes.subarray(nonceBytes, ciphertextOffset);
  decipher.setAuthTag(tag);
  const ciphertext = bytes.subarray(ciphertextOffset);
  const text = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return text.toString('utf8');
}

/** Keep revision keys on the server. Never return key bytes to callers. */
export function memoryKeys(directory: string)
{
  requireDirectory(directory);

  /** Keep an existing key and refuse to restore a destroyed revision. */
  function provision(identity: MemoryIdentity): string
  {
    const keyReference = reference(identity);
    requireDirectory(directory);
    if (!existsSync(`${directory}/${keyReference}`)) {
      publishKey(directory, identity, randomBytes(keyBytes), false);
    }
    if (readKey(directory, identity) === MemoryKeyStatus.Destroyed) {
      throw new Error(destroyedKey);
    }
    return `key:${keyReference}`;
  }

  /** Remove an unfinished key only after the caller has excluded a delayed write. */
  function discardUnpublished(identity: MemoryIdentity): void
  {
    requireDirectory(directory);
    const destination = `${directory}/${reference(identity)}`;
    // Hold the fact lock so a key cannot appear between the check and removal.
    if (existsSync(destination)) {
      return;
    }
    rmSync(`${destination}-pending`, { force: true });
    syncPath(directory);
  }

  /** Replace this revision’s key and clear any pending copy left by a crash. */
  function remove(identity: MemoryIdentity): void
  {
    publishKey(directory, identity, Buffer.alloc(0), true);
    // Remove copies left by a crash between publishing a hard link and removing its temporary name.
    const temporary = `${directory}/${reference(identity)}-pending`;
    rmSync(temporary, { force: true });
    syncPath(directory);
  }

  /** Validate the text and seal it for this revision only. */
  function encrypt(identity: MemoryIdentity, text: string)
  {
    memoryTextSchema.parse(text);
    const key = readKey(directory, identity);
    if (key === MemoryKeyStatus.Destroyed) {
      throw new Error(destroyedKey);
    }
    const nonce = randomBytes(nonceBytes);
    const cipher = createCipheriv(algorithm, key, nonce, cipherOptions);
    cipher.setAAD(binding(identity));
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const bytes = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
    return { ciphertext: bytes.toString('base64'), keyId: `key:${reference(identity)}` };
  }

  /** Reject a reference to another revision before reading any key bytes. */
  function checkIdentity(
    identity: MemoryIdentity,
    value: Pick<ReturnType<typeof encrypt>, 'keyId'>,
  ): void
  {
    if (value.keyId !== `key:${reference(identity)}`) {
      throw new Error('Memory key identity mismatch');
    }
  }

  /** Check the saved revision and return null if its key has been destroyed. */
  function decrypt(identity: MemoryIdentity, value: ReturnType<typeof encrypt>)
  {
    checkIdentity(identity, value);
    const key = readKey(directory, identity);
    if (key === MemoryKeyStatus.Destroyed) {
      return null;
    }
    return readText(key, identity, value.ciphertext);
  }

  /** Report the state of a revision without creating a key or exposing its contents. */
  function status(identity: MemoryIdentity): KeyStatus
  {
    requireDirectory(directory);
    if (!existsSync(`${directory}/${reference(identity)}`)) {
      return MemoryKeyStatus.Missing;
    }
    const key = readKey(directory, identity);
    if (key === MemoryKeyStatus.Destroyed) {
      return MemoryKeyStatus.Destroyed;
    }
    return MemoryKeyStatus.Available;
  }
  return { provision, discardUnpublished, delete: remove, encrypt, decrypt, status, checkIdentity };
}
