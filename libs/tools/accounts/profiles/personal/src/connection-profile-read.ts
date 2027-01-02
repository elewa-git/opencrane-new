/**
 * @file Show a member one of their own saved accounts without its credential.
 * The status describes the saved record. It never promises that a tool call will succeed.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { history } from '@opencrane/event-store/event-history';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { readActiveMember } from '@opencrane/people-access/member-authority';

const id = recordIdSchema;
const referenceSchema = z.strictObject({ serverId: id, profileId: id });
const identitySchema = z.object({ userId: id, serverId: id, profile: id });
import {
  personalProfileMetadataSchema as metadataSchema,
} from '@opencrane/protocol-tools-personal';
import { connectionAccount } from '@opencrane/tools-credentials-profiles/account';


/** Read the caller's exact profile. Saved material never proves an upstream identity. */
export async function readOwnConnectionProfile(store: EventStore, binding: Binding,
  memberId: string, raw: unknown) {
  const reference = referenceSchema.parse(raw);
  id.parse(memberId);
  let metadata: z.infer<typeof metadataSchema> | null = null;
  let failure: Error | undefined;
  try {
    metadata = await loadMetadata(store, binding.silo, memberId, reference);
  } catch (error) {
    failure = new Error('Profile history unavailable', { cause: error });
  }
  // Check current membership after loading, even when history failed or the profile is missing.
  await readActiveMember(store, binding, memberId);
  if (failure) {
    throw failure;
  }
  return metadata;
}

/** Check server availability against the saved profile without using its credential. */
async function loadMetadata(store: EventStore, silo: string, memberId: string,
  reference: z.infer<typeof referenceSchema>) {
  const { serverId, profileId } = reference;
  const subject = `connection-${memberId}-${serverId}-${profileId}`;
  const deadline = performance.now() + 10_000;
  const rows = await history(store, subject, silo, deadline);
  const control = await history(store, `connection-control-${memberId}-${serverId}`, silo, deadline);
  const serverRows = await history(store, `mcp-${serverId}`, silo, deadline);
  if (rows.length === 0) {
    return null;
  }
  if (!matchesOwnRows(rows, subject, memberId, reference)) return null;
  const profile = foldConnection(rows);
  const saved = profile.data;
  const server = connectionServer(serverRows, saved?.activation.connectionId ?? '');
  const serverAvailable = server.available && Date.now() < server.expiresAt &&
    saved?.activation.endpointDigest === server.endpointDigest;
  const account = saved && connectionAccount(saved.activation);
  const status = account ? 'verified' as const : profile.status;
  // Treat every control record as a block, matching bearer saves and explicit selection.
  const metadata = { serverId, profileId, profileRevision: profile.sequence,
    status, ...(account ? { accountLabel: account.subject } : {}), generation: saved?.activation.generation ?? null,
    adminBlocked: control.length > 0, serverAvailable, callsAvailable: false };
  return metadataSchema.parse(metadata);
}

/** Require every event to belong to this member and the selected profile. */
function matchesOwnRows(rows: Awaited<ReturnType<typeof history>>, subject: string,
  memberId: string, reference: z.infer<typeof referenceSchema>) {
  for (const row of rows) {
    const identity = identitySchema.safeParse(row.event.data);
    if (row.event.subject !== subject || !identity.success ||
        identity.data.userId !== memberId || identity.data.serverId !== reference.serverId ||
        identity.data.profile !== reference.profileId) {
      return false;
    }
  }
  return true;
}
