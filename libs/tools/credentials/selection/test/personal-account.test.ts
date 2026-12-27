/** @file Check which saved personal account details can be reused after selection. */
import assert from 'node:assert/strict';
import { afterEach, it, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';
import { emptyToolPolicy } from '@opencrane/projections-tools-policy';
import * as connections from '@opencrane/tools-credentials-history/personal';
import * as policyReader from '@opencrane/tools-review/choices';

import { selectedPersonalAccount } from '../src/personal.ts';

const wire = {
  member: 'alice',
  firstAccount: 'account-a',
  secondAccount: 'account-b',
  server: 'server',
  profile: 'personal',
  otherProfile: 'someone-else',
  connection: 'installed',
  select: 'select',
  principal: 'human',
  create: 'bearer_create',
  rotate: 'bearer_rotation',
  created: 'connection.created',
  refreshed: 'connection.refreshed',
  tool: 'identity',
  allow: 'allow',
  saved: 'saved_unverified',
  unavailable: 'unavailable',
} as const;
const firstRevision = 1;
const validForMs = 60_000;
const digestLength = 64;
const identityRevision = 'b'.repeat(digestLength);
const foreignProfile = 'foreign profile';
const changedRevision = 'identity revision';
const changes = [foreignProfile, changedRevision] as const;
const savedAccountSchema = connectionCreatedDataSchema.required({ activation: true });

function restore()
{
  vi.restoreAllMocks();
}

afterEach(restore);

function savedProfile(subject: string = wire.firstAccount, sequence = firstRevision): StoredEvent
{
  const operationId = `operation-${sequence}`;
  const first = sequence === firstRevision;
  const account = {
    issuer: 'https://mcp.example.test/mcp',
    subject,
    scopes: [],
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
  const activation = {
    connectionId: wire.connection,
    ownerKind: wire.profile,
    purpose: wire.profile,
    generation: sequence,
    uid: 'uid',
    resourceVersion: String(sequence),
    endpointDigest: 'a'.repeat(digestLength),
    operationId,
    changedBy: wire.member,
    expectedSequence: sequence - 1,
    appendUntil: Date.now() + validForMs,
    reason: first ? wire.create : wire.rotate,
    verification: { toolName: wire.tool, toolRevision: identityRevision, account },
  };
  const profile = {
    userId: wire.member,
    serverId: wire.server,
    profile: wire.profile,
    secretRef: 'secret:fixture',
    activation,
  };
  const data = connectionCreatedDataSchema.parse(profile);
  const type = first ? wire.created : wire.refreshed;
  const event = envelope('test', 'connection-alice-server-personal', type, data, operationId);
  event.principal = { kind: wire.principal, id: wire.member };
  return { event, sequence };
}

function selection()
{
  const command = {
    action: wire.select,
    userId: wire.member,
    serverId: wire.server,
    connectionId: wire.connection,
    profileId: wire.profile,
    profileRevision: firstRevision,
    expectedSequence: 0,
  };
  const parsed = connectionSelectedDataSchema.parse(command);
  assert.equal(parsed.action, wire.select);
  return parsed;
}

function reviewedPolicy()
{
  const expiry = new Date(Date.now() + validForMs);
  const tool = {
    name: wire.tool,
    revision: identityRevision,
    readOnly: true,
    reviewed: true,
    costCents: 0 as const,
    mode: wire.allow,
    suggestion: wire.allow,
  } satisfies ReturnType<typeof policyReader.toolPolicyFromRows>['tools'][number];
  return {
    ...emptyToolPolicy(),
    accountMode: wire.profile,
    published: true,
    identityTool: wire.tool,
    expiresAt: expiry.toISOString(),
    tools: [tool],
  } satisfies ReturnType<typeof policyReader.toolPolicyFromRows>;
}

function foldedChangedAccountIsBlocked()
{
  const original = savedProfile();
  const first = connections.foldConnection([original]);
  assert.equal(first.status, wire.saved);
  const replacement = savedProfile(wire.secondAccount, 2);
  const revised = connections.foldConnection([original, replacement]);
  assert.equal(revised.status, wire.unavailable);
}

it('blocks a changed account in the profile fold itself', foldedChangedAccountIsBlocked);

async function selectedChangedAccountIsBlocked()
{
  const original = savedProfile();
  const replacement = savedProfile(wire.secondAccount, 2);
  const firstState = connections.foldConnection([original]);
  const replacementState = connections.foldConnection([replacement]);
  const data = savedAccountSchema.parse(replacement.event.data);

  // Give selection a changed account that the profile history would normally refuse.
  const latest = { ...replacementState, status: wire.saved, data } as const;
  const history = vi.spyOn(connections, 'foldConnection');
  history.mockReturnValueOnce(latest);
  history.mockReturnValueOnce(firstState);
  const review = vi.spyOn(policyReader, 'toolPolicyFromRows');
  review.mockReturnValue(reviewedPolicy());
  const account = await selectedPersonalAccount([original, replacement], [], selection());
  assert.equal(account, null);
}

it('compares the selected account independently of the replacement fold',
  selectedChangedAccountIsBlocked);

async function refusesMismatchedEvidence(guard: typeof changes[number])
{
  const row = savedProfile();
  const choice = selection();
  const policy = reviewedPolicy();
  const review = vi.spyOn(policyReader, 'toolPolicyFromRows');
  review.mockReturnValue(policy);
  const initial = await selectedPersonalAccount([row], [], choice);
  assert.ok(initial);
  if (guard === foreignProfile) {
    choice.profileId = wire.otherProfile;
  } else {
    const identity = policy.tools[0];
    assert.ok(identity);
    identity.revision = 'c'.repeat(digestLength);
  }
  const changed = await selectedPersonalAccount([row], [], choice);
  assert.equal(changed, null);
}

it.each(changes)('refuses saved bearer evidence with a changed %s', refusesMismatchedEvidence);
