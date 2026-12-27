/**
 * @file Create and use the encryption key for each chat.
 *
 * The server and workers share a directory of keys. Deleting one key makes that chat unreadable and
 * leaves the others alone.
 */
import { sha256Hex } from '@opencrane/events-digest';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';

/** Name a key file without revealing the installation or chat id. */
function reference(silo: string, conversation: string) {
  const identity = JSON.stringify([silo, conversation]);
  return sha256Hex(identity);
}

/** Give a member’s private survey and welcome answers their own key, apart from any chat. */
export function onboardingKeyIdentity(memberId: string) {
  return `personal:${memberId}`;
}

/** Encrypt bytes and bind them to one chat, so they cannot be opened as another chat’s data. */
function encryptBytes(key: Buffer, identity: Buffer, plaintext: Buffer) {
  const initialisationVector = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, initialisationVector);
  cipher.setAAD(identity);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([initialisationVector, cipher.getAuthTag(), ciphertext]);
}

/** Open encrypted bytes. Throw when they were damaged or belong to another chat. */
function decryptBytes(key: Buffer, identity: Buffer, encrypted: Buffer) {
  if (encrypted.length < 28) throw new Error('Encrypted conversation data is damaged');
  const cipher = createDecipheriv('aes-256-gcm', key, encrypted.subarray(0, 12));
  cipher.setAAD(identity);
  cipher.setAuthTag(encrypted.subarray(12, 28));
  return Buffer.concat([cipher.update(encrypted.subarray(28)), cipher.final()]);
}

/** Load the key that protects the stored chat keys. Installations without one store them as is. */
function wrappingKey(path: string | undefined) {
  if (!path) return undefined;
  const key = readFileSync(path);
  if (key.length !== 32) throw new Error('Conversation wrapping key must be 32 bytes');
  return key;
}

/** Make sure that a new file name survives a power loss. */
function syncDirectory(directory: string) {
  const descriptor = openSync(directory, 'r');
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

/** Save a new key once, even when the server and a worker try at the same time. */
function publishKey(path: string, key: Buffer) {
  // Publish only a complete key when a server and worker both try to create it.
  const temporary = `${path}-${randomUUID()}.pending`;
  const descriptor = openSync(temporary, 'wx', 0o600);
  try {
    try {
      writeFileSync(descriptor, key);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    linkSync(temporary, path);
  } catch (error) {
    // A concurrent writer can publish first and remove this unused name.
    const anotherKeyPublished = error instanceof Error && 'code' in error &&
      (error.code === 'EEXIST' || (error.code === 'ENOENT' && existsSync(path)));
    if (!anotherKeyPublished) {
      throw error;
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Clear up unfinished key files after the real key is safely saved. */
function finishPublication(path: string) {
  const directory = dirname(path);
  const prefix = basename(path) + '-';
  // Remove abandoned names only once the real key exists, so a competing writer can use it.
  for (const name of readdirSync(directory)) {
    if (name.startsWith(prefix) && name.endsWith('.pending')) {
      rmSync(join(directory, name), { force: true });
    }
  }
  syncDirectory(directory);
}

/** Store each conversation key separately so deleting one does not affect another. */
export function conversationKeys(directory: string, wrappingKeyFile?: string) {
  const masterKey = wrappingKey(wrappingKeyFile);

  /** Bind encrypted data to its installation and chat. */
  function identity(silo: string, conversation: string) {
    return Buffer.from(JSON.stringify([silo, conversation]));
  }

  /** Locate the key file of one chat. */
  function keyPath(silo: string, conversation: string) {
    return `${directory}/${reference(silo, conversation)}`;
  }

  /** Load the key of one chat. Throw when it is missing or damaged. */
  function conversationKey(silo: string, conversation: string) {
    const storedKey = readFileSync(keyPath(silo, conversation));
    if (!masterKey) {
      if (storedKey.length !== 32) {
        throw new Error('Conversation key is damaged');
      }
      return storedKey;
    }
    const unwrapped = decryptBytes(masterKey, identity(silo, conversation), storedKey);
    if (unwrapped.length !== 32) throw new Error('Conversation key is damaged');
    return unwrapped;
  }

  return {
    /** Create the key if it does not exist. Call this before the first encryption for a chat. */
    provision(silo: string, conversation: string) {
      const path = keyPath(silo, conversation);
      if (!existsSync(path)) {
        const firstCreated = mkdirSync(directory, { recursive: true, mode: 0o700 });
        if (firstCreated) {
          syncDirectory(dirname(firstCreated));
        }
        const newKey = randomBytes(32);
        const storedKey = masterKey
          ? encryptBytes(masterKey, identity(silo, conversation), newKey)
          : newKey;
        publishKey(path, storedKey);
      }
      finishPublication(path);
    },
    /** Encrypt text and name its key. Throw when the key was never created or was deleted. */
    encrypt(silo: string, conversation: string, text: string) {
      const bytes = Buffer.from(text, 'utf8');
      const encrypted = encryptBytes(conversationKey(silo, conversation), identity(silo, conversation), bytes);
      return {
        ciphertext: encrypted.toString('base64'),
        keyId: `key:${reference(silo, conversation)}`,
      };
    },
    /** Open saved text. Throw when its key is missing or belongs to another chat. */
    decrypt(silo: string, conversation: string, value: unknown) {
      const data = z.object({ ciphertext: z.string(), keyId: z.string() }).parse(value);
      if (data.keyId !== `key:${reference(silo, conversation)}`) {
        throw new Error('Conversation key mismatch');
      }
      const encrypted = Buffer.from(data.ciphertext, 'base64');
      const bytes = decryptBytes(conversationKey(silo, conversation), identity(silo, conversation), encrypted);
      return bytes.toString('utf8');
    },
  };
}
