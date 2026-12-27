/** @file Save one reviewed identity tool and the grants that allow a member to use it. */

import assert from 'node:assert/strict';

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { grantStream } from '@opencrane/authz/members';
import { envelope } from '@opencrane/event-store/model-event';
import { privateChatHistory } from '@opencrane/models-requests-fixture/admission';

import { personalKeyApproval } from '../src/personal-key.ts';

const memberId = 'alice';
const serverId = 'reviews';
const connectionId = 'personal';
const toolName = 'identity';
/** Spell the reviewed wire values independently of production grant and policy constants. */
const ReviewExample = {
  Server: 'mcp_server',
  Personal: 'personal',
  Read: 'Read identity',
  Allowed: 'allow',
  Remote: 'remote',
  Member: 'member',
  Team: 'team',
  Human: 'human',
  Administrator: 'admin',
} as const;
const resourceType = ReviewExample.Server;
const accountMode = ReviewExample.Personal;
const reviewer = 'admin';
const locator = 'https://mcp.example.test/identity';
const subject = 'mcp-reviews';
const grantSubject = grantStream(resourceType, serverId);
const schemaDigest = 'e1984530fdb35996d8fa3ef2b202a6ff7afde1e7e411e0fc2c2c99e87c87bf0d';
const revision = '0f62da70c943d3d1ec7f50026d0123b9ec96689f4e6959d492d6aa0b398ae3a5';
const reviewDigest = '32a2d0d3a24ea2d39692f8c00528c98e045db888fcc1e9437fdb02089b5847aa';
const catalogueLifetimeMs = 300_000;
const review = {
  action: ReviewExample.Read, consequence: 'Confirm the account',
  targetArgument: 'id', fields: ['id'], stepUp: false,
};
const tool = {
  name: toolName, revision, reviewed: false, readOnly: true, review, costCents: 0,
  definition: '{"name":"identity","inputSchema":{"type":"object"},"annotations":{"readOnlyHint":true}}',
};
const choice = { name: toolName, revision, reviewDigest, mode: ReviewExample.Allowed };
const registration = { serverId, kind: ReviewExample.Remote, locator, registeredBy: reviewer };
const publication = { serverId, publishedBy: reviewer };
const withdrawal = { serverId, unpublishedBy: reviewer };
const direct = { granteeKind: ReviewExample.Member, granteeId: memberId };
const teamId = 'sales';
const viaTeam = { granteeKind: ReviewExample.Team, granteeId: teamId };
const resource = { resourceType, resourceId: serverId };

/** Advance individual event streams while the projected permission still reports access. */
export async function accountReview(team = false)
{
  const { store, binding, permissions } = privateChatHistory();
  const review = await saveAccountReview(store, binding, team);
  return { ...review, binding, permissions };
}

/** Publish the same reviewed tool for the in-memory checks and the independent process test. */
export async function saveAccountReview(store: EventStore, binding: Binding, team = false)
{
  const silo = binding.silo;
  const approve = personalKeyApproval(store, binding);
  const recipient = team ? viaTeam : direct;

  /** Use the real event validators, sequence numbers and stored grant checks. */
  async function save(stream: string, type: string, data: Parameters<typeof envelope>[3])
  {
    const event = envelope(silo, stream, type, data);
    event.principal = { kind: ReviewExample.Human, id: reviewer };
    const expectedSequence = await store.head(stream);
    const command = { event, expectedSequence };
    const saved = await store.append(command);
    assert.equal(saved.status, 'appended');
    return saved.sequence;
  }

  /** Restore the same apparent permission at a later log position. */
  function grant()
  {
    const given = { ...resource, ...recipient, grantedBy: reviewer };
    return save(grantSubject, 'grant.given', given);
  }

  /** Withdraw the selected member or team grant. */
  function revoke()
  {
    const revoked = { ...resource, ...recipient, revokedBy: reviewer };
    return save(grantSubject, 'grant.revoked', revoked);
  }

  /** Keep the tool and catalogue unchanged while advancing the registration stream. */
  async function republish()
  {
    await save(subject, 'mcp.server_unpublished', withdrawal);
    return save(subject, 'mcp.server_published', publication);
  }

  /** Change then restore Alice's membership of the team that supplies her grant. */
  async function rejoin()
  {
    const removed = { teamId, memberId, removedBy: reviewer };
    const added = { teamId, memberId, addedBy: reviewer };
    await save('team-sales', 'team.member_removed', removed);
    await save('team-sales', 'team.member_added', added);
  }

  /** Restore Alice's original role at a new membership position. */
  async function restoreRole()
  {
    const { Member, Administrator } = ReviewExample;
    const promotion = { memberId, previousRole: Member, newRole: Administrator, changedBy: reviewer };
    const returnToMember = { memberId, previousRole: Administrator, newRole: Member, changedBy: reviewer };
    await save('member-alice', 'member.role_changed', promotion);
    await save('member-alice', 'member.role_changed', returnToMember);
  }

  /** Append an unrelated team change that cannot give Alice access to this server. */
  function unrelated()
  {
    const created = { teamId: 'another', name: 'Another', createdBy: reviewer };
    return save('team-another', 'team.created', created);
  }

  if (team)
  {
    const added = { teamId, memberId, addedBy: reviewer };
    await save('team-sales', 'team.member_added', added);
  }
  await grant();
  await save(subject, 'mcp.server_registered', registration);
  const now = Date.now();
  const checked = new Date(now);
  const expiry = new Date(now + catalogueLifetimeMs);
  const discovered = {
    serverId, connectionId, accountMode, schemaDigest, tools: [tool], toolCount: 1,
    checkedAt: checked.toISOString(), expiresAt: expiry.toISOString(),
  };
  const policyRevision = await save(subject, 'mcp.server_discovered', discovered);
  const reviewed = {
    serverId, connectionId, accountMode, policyRevision, identityTool: toolName,
    catalogueDigest: schemaDigest, reviewedBy: reviewer, tools: [choice],
  };
  await save(subject, 'mcp.server_reviewed', reviewed);
  const sequence = await save(subject, 'mcp.server_published', publication);
  const reference = { memberId, serverId, connectionId, silo, sequence };
  return {
    approve, reference, grant, revoke, rejoin, republish, restoreRole, unrelated,
    store, expiry,
  };
}
