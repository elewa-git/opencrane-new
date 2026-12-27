/** @file Store a personal ChatGPT grant and serialise changes for the same member. */

import { randomBytes } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { EncryptJWT, jwtDecrypt } from 'jose';

import { sha256Hex } from '@opencrane/events-digest';
import { missingFile } from '@opencrane/secrets-files/missing';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';

import { credential, type Credential, type CredentialClient as Client } from './schema.ts';

/** Store a grant under the same reference format as the provider file reader. */
const prefix = 'secret:provider-';
const privateNameBytes = 32;
const keyManagement = 'dir';
const contentEncryption = 'A256GCM';
const issuer = 'OpenCrane ChatGPT link';
const storedCredential = credential.partial({ consentId: true });

/** Order grant changes and the start of a send for one member at a time. */
function ownerQueue()
{
  const mutations = new Map<string, Promise<void>>();
  /** Queue writes per owner so a disconnect runs even if the previous save failed. */
  return async function mutate(owner: string, operation: () => Promise<void>)
  {
    const previous = mutations.get(owner) ?? Promise.resolve();
    const next = previous.then(operation, operation);
    mutations.set(owner, next);
    try {
      await next;
    } finally {
      if (mutations.get(owner) === next)
        mutations.delete(owner);
    }
  };
}

/** Keep file references and encryption settings private to this registered client. */
function grantFiles(config: Client, key: Uint8Array)
{
  const secrets = providerSecrets(config.directory);

  /** Only a missing file means unlinked. A corrupt or misplaced grant must fail closed. */
  async function read(owner: string)
  {
    try {
      const encrypted = await secrets.read(prefix + owner);
      const { payload } = await jwtDecrypt(encrypted, key, {
        issuer, audience: config.clientId, subject: owner,
        keyManagementAlgorithms: [keyManagement], contentEncryptionAlgorithms: [contentEncryption],
      });
      const saved = storedCredential.parse(payload['credential']);
      // Identify an older grant by its encrypted file until renewal saves the id with it.
      return { ...saved, consentId: saved.consentId ?? sha256Hex(encrypted) };
    } catch (error) {
      if (missingFile.safeParse(error).success)
        return undefined;
      throw error;
    }
  }

  /** Encrypt a grant for its owner and write it under a random private name. */
  async function stage(owner: string, value: Credential)
  {
    const header = { alg: keyManagement, enc: contentEncryption };
    const grant = new EncryptJWT({ credential: value });
    grant.setProtectedHeader(header);
    grant.setIssuer(issuer);
    grant.setAudience(config.clientId);
    grant.setSubject(owner);
    const encrypted = await grant.encrypt(key);
    const randomName = randomBytes(privateNameBytes);
    const name = randomName.toString('hex');
    await secrets.save(prefix + name, encrypted);
    return name;
  }

  /** Swap a staged grant in for the owner's grant in one rename. */
  async function publish(name: string, owner: string)
  {
    await rename(join(config.directory, name), join(config.directory, owner));
  }

  /** Remove a staged file or a grant after its owner has disconnected. */
  function remove(name: string)
  {
    return secrets.remove(prefix + name);
  }

  return { read, stage, publish, remove };
}

/** Serialise changes for one member and recheck permission before publishing their grant. */
export function credentialStore(config: Client, key: Uint8Array)
{
  const files = grantFiles(config, key);
  const { read, stage, publish } = files;
  const mutate = ownerQueue();

  /** Stage the new grant privately so a failed reconnection leaves the old one usable. */
  async function save(owner: string, value: Credential, confirm: () => Promise<void>)
  {
    const name = await stage(owner, value);
    /** Check the account and current permissions immediately before publishing the grant. */
    async function replace()
    {
      const current = await read(owner);
      if (current && current.subject !== value.subject) {
        throw new Error('Disconnect before changing ChatGPT account');
      }
      await confirm();
      await publish(name, owner);
    }
    try {
      await mutate(owner, replace);
    } finally {
      await files.remove(name);
    }
  }

  /**
   * Keep a disconnect or new sign-in from replacing the checked grant during a final
   * access check. Start the operation in the queue, without waiting for any model reply.
   */
  async function withCurrent(owner: string, expected: Credential, operation: () => Promise<void>)
  {
    /** Skip the operation if the grant changed while waiting. */
    async function checkGrant()
    {
      const current = await read(owner);
      if (isDeepStrictEqual(current, expected))
        await operation();
    }
    await mutate(owner, checkGrant);
  }

  /**
   * Replace a grant during renewal only if it is still the one renewal started from. Returns
   * false without writing when the member disconnected or linked again in the meantime, so a
   * late renewal can never bring back or overwrite a grant. Throws if `confirm` refuses.
   */
  async function rotate(owner: string, expected: Credential, value: Credential,
    confirm: () => Promise<void>)
  {
    const name = await stage(owner, value);
    let published = false;
    /** Recheck membership just before publishing the replacement. */
    async function replace()
    {
      await confirm();
      await publish(name, owner);
      published = true;
    }
    try {
      await withCurrent(owner, expected, replace);
    } finally {
      await files.remove(name);
    }
    return published;
  }
  /** Delete the local grant after any pending replacement for this member. */
  function remove(owner: string, confirm: () => Promise<void>)
  {
    /** Reject a removal if membership changed while the operation waited in the queue. */
    async function disconnect()
    {
      await confirm();
      await files.remove(owner);
    }
    return mutate(owner, disconnect);
  }
  return { read, save, rotate, remove, withCurrent };
}
