/** @file Record which private operations have already started or been confirmed. */

import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';

import { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';
import { missingFile } from '@opencrane/secrets-files/missing';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';
import { providerFilePath, providerReference } from '@opencrane/secrets-files/reference';

/** Keep these names stable because each one determines a private filename. */
const JournalEntry = {
  /** Save the operation and deadline before creating a private copy. */
  Preparation: 'stage',
  /** Identify the original object returned by the create request. */
  Identity: 'identity',
  /** Keep the expected object identity until removal is confirmed. */
  Deletion: 'deletion',
  /** Reserve the only request that can create this private copy. */
  Create: 'create',
  /** Prevent a second attempt after an uncertain provider reply. */
  Send: 'send',
  /** Keep the original confirmation after a completed revocation. */
  Revoked: 'revoked',
  /** Reserve the only attempt to send a revocation. */
  RevokeSend: 'revoke-send',
} as const;

/** Record only a successful revocation. Never put the provider reply in the journal. */
const confirmedRevocation = 'confirmed';

/** Name a private record using its operation and the purpose of the saved evidence. */
type EntryName = typeof JournalEntry[keyof typeof JournalEntry];

/** Check all three fields before accepting an observed object as the original copy. */
const identitySchema = z.strictObject({
  reference: z.string(),
  uid: z.string(),
  resourceVersion: z.string(),
});

/** Identify the exact Kubernetes Secret seen during creation or removal. */
type Identity = z.infer<typeof identitySchema>;

/** Reject a preparation saved for another operation or an invalid event position. */
function preparationSchema(operationId: string)
{
  const integer = z.int();
  return z.strictObject({
    operationId: z.literal(operationId),
    reference: z.string(),
    expectedSequence: integer.nonnegative(),
    appendUntil: integer.positive(),
  });
}

/** Bind a pending write to its reference, expected sequence and last allowed append time. */
type Preparation = z.infer<ReturnType<typeof preparationSchema>>;

/** Keep repair records private. These records never decide which connection is active. */
export function connectionStageJournal(directory: string)
{
  const files = providerSecrets(directory);

  /** Separate different kinds of records even when their names match. */
  function reference(kind: EntryName, name: string)
  {
    const digest = sha256HexOfJson([kind, name]);
    return providerReference(digest);
  }

  /** Flush both the record and its directory before confirming a durable write. */
  async function publish(path: string, value: string)
  {
    await files.save(path, value);
    const filename = providerFilePath(directory, path);
    // Flush the file and its name before returning a confirmed recovery record.
    for (const target of [filename, directory]) {
      const descriptor = await open(target, 'r');
      try
      {
        await descriptor.sync();
      }
      finally
      {
        await descriptor.close();
      }
    }
  }

  /** Check that a retry refers to the same saved preparation. */
  async function prepared(record: Preparation, create: boolean)
  {
    const path = reference(JournalEntry.Preparation, record.operationId);
    const expected = JSON.stringify(record);
    if (create) {
      await publish(path, expected);
    }
    try
    {
      return await files.read(path) === expected;
    }
    catch (error)
    {
      if (missingFile.safeParse(error).success) {
        return false;
      }
      throw error;
    }
  }

  /** Load the named operation and reject malformed recovery records. */
  async function preparation(operationId: string): Promise<Preparation | undefined>
  {
    try
    {
      const path = reference(JournalEntry.Preparation, operationId);
      const contents = await files.read(path);
      const schema = preparationSchema(operationId);
      return schema.parse(JSON.parse(contents));
    }
    catch (error)
    {
      if (missingFile.safeParse(error).success) {
        return undefined;
      }
      throw new Error('Connection preparation unavailable', { cause: error });
    }
  }

  /** Distinguish an absent record from a damaged identity. */
  async function readIdentity(kind: EntryName, name: string): Promise<Identity | undefined>
  {
    try
    {
      const path = reference(kind, name);
      const contents = await files.read(path);
      const checked = identitySchema.safeParse(JSON.parse(contents));
      if (!checked.success) {
        throw new Error('Connection recovery record invalid');
      }
      return checked.data;
    }
    catch (error)
    {
      if (missingFile.safeParse(error).success) {
        return undefined;
      }
      throw new Error('Connection recovery record unavailable', { cause: error });
    }
  }

  /** Accept only the first identity recorded for this operation. */
  async function saveIdentity(kind: EntryName, observed: Identity)
  {
    const path = reference(kind, observed.reference);
    const expected = JSON.stringify(observed);
    // Publish once and compare privately, including when another worker got the reply first.
    await publish(path, expected);
    return await files.read(path) === expected;
  }

  /** Read the original object identity for recovery. */
  async function identity(name: string)
  {
    return readIdentity(JournalEntry.Identity, name);
  }

  /** Preserve the original create reply for later checks. */
  async function pin(observed: Identity)
  {
    return saveIdentity(JournalEntry.Identity, observed);
  }

  /** Let only the first worker send a request that cannot safely be repeated. */
  async function claimOnce(kind: EntryName, name: string)
  {
    const path = reference(kind, name);
    const attemptId = randomUUID();
    // Save before sending. A lost reply must never cause a second attempt.
    await publish(path, attemptId);
    return await files.read(path) === attemptId;
  }

  /** Reserve the single attempt to create this object. */
  async function claimCreate(name: string)
  {
    return claimOnce(JournalEntry.Create, name);
  }

  /** Reserve the single attempt to send this request. */
  async function claimSend(name: string)
  {
    return claimOnce(JournalEntry.Send, name);
  }

  /** Check whether the request could already have reached the provider. */
  async function hasSendClaim(name: string)
  {
    try
    {
      await files.read(reference(JournalEntry.Send, name));
      return true;
    }
    catch (error)
    {
      if (missingFile.safeParse(error).success) {
        return false;
      }
      throw error;
    }
  }

  /** Look up the object whose removal still needs confirmation. */
  async function deletion(name: string)
  {
    return readIdentity(JournalEntry.Deletion, name);
  }

  /** Keep the original identity until removal can be confirmed. */
  async function markDeletion(observed: Identity)
  {
    // Keep the exact identity across restart while Kubernetes waits for finalisers.
    return saveIdentity(JournalEntry.Deletion, observed);
  }

  /** Record a confirmed revocation without repeating an uncertain request. */
  async function revokeOnce(operationId: string, send: () => Promise<void>)
  {
    const path = reference(JournalEntry.Revoked, operationId);
    try
    {
      return await files.read(path) === confirmedRevocation;
    }
    catch (error)
    {
      if (!missingFile.safeParse(error).success) {
        throw error;
      }
    }
    if (!await claimOnce(JournalEntry.RevokeSend, operationId)) {
      return false;
    }
    await send();
    // Save only the successful status. Provider bodies can contain private material.
    await publish(path, confirmedRevocation);
    return true;
  }

  return { prepared, preparation, identity, pin, claimCreate, claimSend, hasSendClaim,
    deletion, markDeletion, revokeOnce };
}
