/** @file Prepare isolated profile tests and check the account details returned by Server. */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { LightMyRequestResponse } from 'fastify';
import { vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { envelope } from '@opencrane/event-store/model-event';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { pgDb } from '@opencrane/projections-database/postgres';
import { personalProfileMetadataSchema } from '@opencrane/protocol-tools-personal';

import { buildServer } from '../../../src/server.ts';
import { AccessRole, ActorId, SharedEvent, MessageField } from '../../conversations/examples.ts';
import { shortDuplicateWindowFixture } from '../../support/process/events/duplicate-window.ts';
import { AccountReview } from '../account-examples.ts';

/** Keep expected response values independent of the code that prepares the HTTP reply. */
export const ConnectionExample = {
  /** Return the same safe reply for a missing profile and an unrecognised change. */
  Unconfirmed: 'unknown',
  /** Withhold private account details from an unauthorised requester. */
  Refused: 'refused',
  /** Hide internal errors while a service cannot confirm access. */
  Unavailable: 'unavailable',
  /** Use a session with no matching member in this silo. */
  Unmapped: 'unmapped',
  /** Issue the session for the organisation containing the saved profile. */
  Organisation: 'org-test',
  /** Save the first personal bearer token. */
  CreateToken: 'bearer_create',
  /** Replace a bearer token while keeping the same profile. */
  RotateToken: 'bearer_rotation',
  /** Record an account without verifying its external identity. */
  Unverified: 'saved_unverified',
  /** Confirm that an administrator blocked the connection. */
  Disabled: 'disabled',
  /** Confirm a saved account change after a retry. */
  Confirmed: 'confirmed',
  /** Request that an administrator block this account. */
  Disable: 'disable',
  /** Record the administrator’s block against the account. */
  BlockedAccount: 'connection.disabled',
  /** Mark the administrator as the reason calls cannot proceed. */
  BlockedByAdmin: 'admin_disabled',
  /** Withdraw the account at its owner’s request. */
  OwnerRequested: 'owner_requested',
  /** Present an account or session belonging to a different installation. */
  OtherSilo: 'foreign',
  /** Record withdrawal of a member’s access. */
  MemberRemoved: 'member.removed',
  /** Remove a member while permission is being checked. */
  Removed: 'removed',
  /** Read changes to the administrator’s membership. */
  AdminStream: 'member-admin',
  /** Read changes to the owner’s membership. */
  MemberStream: 'member-alice',
  /** Read live changes to ownership in this silo. */
  OwnershipStream: 'ownership-test',
  /** Simulate a slow history read before the short write deadline. */
  SlowRead: 'slow',
  /** Select an account held by the company. */
  Company: 'company',
  /** Substitute a different silo in a saved record. */
  SiloField: 'silo',
  /** Confirm a saved choice of profile. */
  Selected: 'selected',
  /** Remove the current profile selection. */
  Clear: 'clear',
  /** Confirm that a saved selection has been cleared. */
  Cleared: 'cleared',
  /** Ask to withdraw an existing account. */
  Revoke: 'revoke',
  /** Try an account that is absent from the saved history. */
  Missing: 'missing',
} as const;

const refused = z.strictObject({
  status: z.enum([
    ConnectionExample.Refused, ConnectionExample.Unconfirmed, ConnectionExample.Unavailable,
  ]),
});
const integer = z.int();
const command = z.strictObject({
  status: z.enum([ConnectionExample.Selected, ConnectionExample.Cleared, ConnectionExample.Disabled]),
  changeRef: z.string(),
  sequence: integer.positive(),
});
const change = z.object({
  status: z.literal(ConnectionExample.Confirmed),
  changeRef: z.string(),
  sequence: integer.positive(),
  action: z.string(),
});
const confirmed = change.catchall(z.json());
const controlled = personalProfileMetadataSchema.extend({ controlRevision: integer.nonnegative() });

/** Check that even a failed request cannot expose the private credential or a cached response. */
export function checkPrivacy(
  response: LightMyRequestResponse,
  logs: string[],
  canary: string,
)
{
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.ok(!response.body.includes(canary));
  const messages = logs.join('\n');
  assert.ok(!messages.includes(canary));
}

/** Read a refusal and reject extra fields that could reveal a private account. */
export function refusalReply(response: LightMyRequestResponse)
{
  return refused.parse(response.json());
}

/** Reject private details or additional fields in a successful profile read. */
export function profileReply(response: LightMyRequestResponse)
{
  return personalProfileMetadataSchema.parse(response.json());
}

/** Require a control revision before an administrator attempts to disable the profile. */
export function adminReply(response: LightMyRequestResponse)
{
  return controlled.parse(response.json());
}

/** Read the exact acknowledgement of a selection, clearance or block. */
export function commandReply(response: LightMyRequestResponse)
{
  return command.parse(response.json());
}

/** Read a recovered change and preserve all its fields for comparison with the first reply. */
export function changeReply(response: LightMyRequestResponse)
{
  return confirmed.parse(response.json());
}

/** Keep each suite's access checks separate from the roles claimed by its session cookie. */
export const ProfileSuite = {
  /** Let Alice read her profile with a regular member grant. */
  Member: AccessRole.Member,
  /** Allow an administrator to inspect metadata without exposing a credential. */
  Admin: AccessRole.Admin,
  /** Exercise a signed write and retry it after the short duplicate window. */
  Disable: ConnectionExample.Disable,
} as const;

type ProfileOperation = typeof ProfileSuite[keyof typeof ProfileSuite];
type ProfileStore = Awaited<ReturnType<typeof natsFixture>>;
const installation = 'test';
const privateCanary = 'private-custody-canary';

/** Record a personal profile and the reviewed server it belongs to. */
async function recordProfile(
  nats: ProfileStore, counter: number, serverId: string, admin: boolean,
)
{
  const profileId = `profile${counter}`;
  const subject = `connection-alice-${serverId}-${profileId}`;
  const locator = 'https://example.test/mcp';
  const hash = createHash('sha256');
  hash.update(JSON.stringify(locator));
  const data = { userId: ActorId.Alice, serverId, profile: profileId,
    secretRef: `secret:${privateCanary}`, activation: {
      connectionId: 'installed', ownerKind: AccountReview.Personal, purpose: AccountReview.Personal,
        generation: 1,
      uid: privateCanary, resourceVersion: privateCanary, endpointDigest: hash.digest('hex'),
      operationId: `save${counter}`, changedBy: ActorId.Alice, expectedSequence: 0,
      appendUntil: Date.now() + 60_000, reason: ConnectionExample.CreateToken,
    } };
  const event = envelope(installation, subject, 'connection.created', data, data.activation.operationId);
  event.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([event]);
  const revision = await nats.store.head(subject);
  const registered = envelope(installation, `mcp-${serverId}`, 'mcp.server_registered',
    { serverId, kind: AccountReview.Remote, locator, registeredBy: AccessRole.Admin });
  const now = Date.now();
  const catalogue = { serverId, connectionId: 'installed', accountMode: AccountReview.Personal,
    tools: [], toolCount: 0, schemaDigest: catalogueDigest([]),
    checkedAt: new Date(now).toISOString(), expiresAt: new Date(now + 300_000).toISOString() };
  const discovered = envelope(installation, registered.subject, 'mcp.server_discovered', catalogue);
  await nats.seed([registered, discovered]);
  const policyRevision = await nats.store.head(registered.subject);
  const reviewed = envelope(installation, registered.subject, 'mcp.server_reviewed', {
    serverId, connectionId: 'installed', accountMode: AccountReview.Personal, tools: [],
    catalogueDigest: catalogue.schemaDigest, policyRevision, reviewedBy: AccessRole.Admin,
  });
  reviewed.principal = { kind: MessageField.Human, id: AccessRole.Admin };
  const published = envelope(installation, registered.subject, 'mcp.server_published',
    { serverId, publishedBy: AccessRole.Admin });
  await nats.seed([reviewed, published]);
  const url = admin
    ? `/api/integrations/${serverId}/members/alice/profiles/${profileId}`
    : `/api/my/tools/${serverId}/profiles/${profileId}`;
  return { serverId, profileId, subject, event, data, revision, url };
}

/** Issue an owner cookie even for non-owners. Only the disable request includes an origin. */
function sessionHeaders(config: ReturnType<typeof testAuthConfig>, mode: ProfileOperation)
{
  const defaultMember = mode === ProfileSuite.Member ? ActorId.Alice : AccessRole.Admin;

  /** Choose the subject and organisation independently to exercise mismatched sessions. */
  function headers(memberId: string = defaultMember, orgId: string = ConnectionExample.Organisation)
  {
    const now = Math.floor(Date.now() / 1000);
    const session = { sub: memberId, orgId, roles: [AccessRole.Owner], authTime: now, exp: now + 60 };
    const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
    if (mode === ProfileSuite.Disable)
      return { cookie, origin: new URL(config.redirectUri).origin };
    return { cookie };
  }
  return headers;
}

/** Give one suite its own stores, credentials, log output and sequence of profile ids. */
export function profileFixture(mode: ProfileOperation)
{
  const admin = mode !== ProfileSuite.Member;
  const config = testAuthConfig({ expectedOrgId: ConnectionExample.Organisation });
  const headers = sessionHeaders(config, mode);
  const logs: string[] = [];
  let nats: ProfileStore;
  let fga: Awaited<ReturnType<typeof openfga>>;
  let storage: Awaited<ReturnType<typeof databases>>;
  let binding: Awaited<ReturnType<typeof createStore>>;
  let counter = 0;

  /** Save logs for the administrator's privacy checks, including after a restart. */
  function write(line: string)
  {
    logs.push(line);
  }

  /** Save the member and apply the same grant to the local authorisation service. */
  async function join(memberId: string)
  {
    let role: string = AccessRole.Member;
    if (memberId === AccessRole.Admin || memberId === AccessRole.Owner)
      role = memberId;
    const data = { memberId, role, email: `${memberId}@example.test`, displayName: memberId };
    const event = envelope(installation, `member-${memberId}`, SharedEvent.MemberJoined, data);
    const expectedSequence = await nats.store.head(event.subject);
    await nats.store.append({ event, expectedSequence });
    const permissions = memberAuthorisation(binding);
    await permissions.handler.handle(event, pgDb(storage.queue));
  }

  /** Map the extra session prefix used when disabling an account. */
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    if (subject === ConnectionExample.Unmapped)
      return Promise.resolve(undefined);
    if (mode === ProfileSuite.Disable)
      return Promise.resolve(subject.replace('session-', ''));
    return Promise.resolve(subject);
  }

  /** Reopen the same stored profiles without carrying over any in-memory route state. */
  function startApp()
  {
    const memberReads = { silo: installation, store: nats.store, binding,
      db: pgDb(storage.queue), feed: { memberId } };
    if (admin)
      return buildServer(config, { memberReads, logDestination: { write } });
    return buildServer(config, { memberReads });
  }

  /** Start services only in the suite's setup hook. */
  async function open()
  {
    nats = mode === ProfileSuite.Disable ? await shortDuplicateWindowFixture() : await natsFixture();
    fga = await openfga();
    storage = await databases();
    binding = await createStore(fga.apiUrl, installation);
    for (const member of [ActorId.Alice, ActorId.Bob, AccessRole.Admin])
      await join(member);
    if (admin)
    {
      await join(AccessRole.Owner);
      vi.stubEnv('LOG_LEVEL', 'info');
    }
    return { nats, fga, storage, binding, app: startApp() };
  }

  /** Release the active app and the services it uses, including after a setup failure. */
  async function close(app: ReturnType<typeof buildServer>)
  {
    await app?.close();
    await storage?.close();
    await fga?.close();
    await nats?.close();
    if (admin)
      vi.unstubAllEnvs();
  }

  /** Use a fresh profile even when a test reconnects the same server. */
  function saved(serverId = `server${counter + 1}`)
  {
    counter += 1;
    return recordProfile(nats, counter, serverId, admin);
  }

  /** Number rotations after all profiles saved so far, including reconnections. */
  function rotationId()
  {
    return `rotate${counter}`;
  }

  return { open, close, join, startApp, headers, saved, rotationId, config, logs, write,
    privateCanary, installation };
}
