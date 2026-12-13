import { randomBytes } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import { credential, type Client, type Credential } from './provider.ts';
import { providerSecrets } from '../provider-secrets.ts';

const missing = z.object({ code: z.literal('ENOENT') });
const prefix = 'secret:provider-';
const issuer = 'OpenCrane ChatGPT link';

/** Bind each encrypted grant to its registered client and member-specific owner. */
export function credentialStore(config: Client, key: Uint8Array) {
  const secrets = providerSecrets(config.directory);
  const mutations = new Map<string, Promise<void>>();

  /** Queue writes per owner so a disconnect runs even if the previous save failed. */
  async function mutate(owner: string, operation: () => Promise<void>) {
    const previous = mutations.get(owner) ?? Promise.resolve();
    const next = previous.then(operation, operation);
    mutations.set(owner, next);
    try {
      await next;
    } finally {
      if (mutations.get(owner) === next) mutations.delete(owner);
    }
  }

  /** Only a missing file means unlinked. A corrupt or misplaced grant must fail closed. */
  async function read(owner: string) {
    try {
      const encrypted = await secrets.read(prefix + owner);
      const { payload } = await jwtDecrypt(encrypted, key, {
        issuer, audience: config.clientId, subject: owner,
        keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
      });
      return credential.parse(payload['credential']);
    } catch (error) {
      if (missing.safeParse(error).success) return undefined;
      throw error;
    }
  }

  /** Stage the new grant privately so a failed reconnection leaves the old one usable. */
  async function save(owner: string, value: Credential, confirm: () => Promise<void>) {
    const encrypted = await new EncryptJWT({ credential: value })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(issuer).setAudience(config.clientId).setSubject(owner).encrypt(key);
    const stage = randomBytes(32).toString('hex');
    await secrets.save(prefix + stage, encrypted);
    /** Check the account and current permissions immediately before publishing the grant. */
    async function replace() {
      const current = await read(owner);
      if (current && current.subject !== value.subject) {
        throw new Error('Disconnect before changing ChatGPT account');
      }
      await confirm();
      await rename(join(config.directory, stage), join(config.directory, owner));
    }
    try {
      await mutate(owner, replace);
    } finally {
      await secrets.remove(prefix + stage);
    }
  }
  /** Delete the local grant after any pending replacement for this member. */
  function remove(owner: string, confirm: () => Promise<void>) {
    /** Reject a removal if membership changed while the operation waited in the queue. */
    async function disconnect() {
      await confirm();
      await secrets.remove(prefix + owner);
    }
    return mutate(owner, disconnect);
  }
  return { read, save, remove };
}
