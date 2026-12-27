import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { databases, openfga } from '@opencrane/authz/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import { AssistantEventType } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { MemberRole } from '@opencrane/events-people-membership';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import { deriveAdmission } from '@opencrane/people/admission';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildGroupProjection } from '@opencrane/projections/group-rebuild';
import { messageJsonSchema } from '@opencrane/protocol-json';
import {
  GroupAction, groupsResponseSchema, type createGroupCommandSchema,
  type addMemberCommandSchema, type removeMemberCommandSchema,
} from '@opencrane/protocol-people-groups';
import type { invitationEmailInputSchema } from '@opencrane/protocol-people-members';
import { buildServer } from '../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { MemberRecord, MemberReply } from '../wire/membership.ts';

const siloId = 'acme';
const organisation = 'org-acme';
const ownerAccount = 'idp-owner';
const identityAccount = 'idp-identity-owner';
const siteOrigin = 'https://app.example.test';
const groupsPath = '/api/groups';
const assistantResource = 'assistant';
const undefinedSubject = 'member-undefined';
const matchingRace = 'same-race';
const opposingRace = 'opposite-race';

const actions = {
  Read: 'GET',
  Write: 'POST',
} as const;

/** Preserve the public responses independently of the identity lookup implementation. */
const AdmissionReply = {
  ConfirmLater: 'confirmation_on_acceptance',
  Mismatch: 'identity_mismatch',
  Ambiguous: 'ambiguous',
  Limit: 'admission_limit',
} as const;

const config = testAuthConfig({ expectedOrgId: organisation });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let count = 0;
// The negative examples deliberately supply a parent or an action on creation.
type CreateGroupExample = ReturnType<typeof createGroupCommandSchema.parse> & {
  parentId?: string;
  action?: ReturnType<typeof removeMemberCommandSchema.parse>['action'];
};

type GroupMembership = ReturnType<typeof addMemberCommandSchema.parse> |
  ReturnType<typeof removeMemberCommandSchema.parse>;

// A caller must not override the group on the route or assign an invitation id.
type MembershipExample = Pick<GroupMembership, 'action' | 'memberId' | 'commandId'> & { groupId?: string };
type InvitationAddress = ReturnType<typeof invitationEmailInputSchema.parse> & { memberId?: string; extra?: string };

interface FixtureAppendOptions
{
  subject: string;
  type: string;
  data: EventPayload;
  apply?: boolean;
  silo?: string;
}

async function appendAndAuthorise(
  { subject, type, data, apply = true, silo = siloId }: FixtureAppendOptions,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: `group-fixture-${++count}`, subject, type, silo, data,
    principal: { kind: PrincipalKind.Human, id: 'owner' },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
  return record;
}
function request(
  method: typeof actions[keyof typeof actions], url = groupsPath,
  payload?: CreateGroupExample | MembershipExample, sub = ownerAccount, orgId = organisation,
)
{
  return app.inject({ method, url, ...(payload ? { payload: JSON.stringify(payload) } : {}), headers: {
    origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, { sub, orgId, roles: [], authTime: 1790856000, exp: 2000000000 })}`,
  } });
}
const initialiseGroupsFixture = async () =>
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  runner = new ProjectionRunner(db, nats.reader, createLogger('groups-test', { level: 'silent' }));
  await runner.initialise(members);
  await runner.initialise(groups);
  for (const [memberId, role] of [['owner', 'owner'], ['bob', 'member'], ['admin', 'admin']] as const) {
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: MemberRecord.Invited,
      data: { memberId, email: `${memberId}@example.test`, role, invitedBy: 'owner', invitationId: `invite-${memberId}`, invitedIdentity: { issuer: config.issuerUrl, sub: `idp-${memberId}` } },
    });
    const joined = { ...event(`group-fixture-${++count}`, `member-${memberId}`, 'member.joined'), silo: 'acme', correlation: {}, principal: { kind: PrincipalKind.Human, id: `idp-${memberId}` }, data: { memberId, email: `${memberId}@example.test`, displayName: memberId, role, invitationId: `invite-${memberId}` } };
    const savedMember = expect((await nats.store.append({ event: joined, expectedSequence: await nats.store.head(joined.subject) })).status);
    savedMember.toBe('appended');
    await auth.handler.handle(joined, db);
  }
  await appendAndAuthorise({
    subject: 'member-identity-owner', type: MemberRecord.Joined,
    data: { memberId: 'identity-owner',
      email: 'identity-owner@example.test', displayName: 'Invitation admin', role: MemberRole.Admin },
  });
  await runner.run(members);
  const invitationEmail = { silo: 'acme', store: nats.store, binding,
    feed: { memberId: resolveMemberId } };
  app = buildServer(config, { invitationEmail, groups: { silo: 'acme', store: nats.store, db, binding,
    feed: { memberId: resolveMemberId } } });
};
beforeAll(initialiseGroupsFixture, 120_000);
const closeGroupsFixture = async () =>
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
};
afterAll(closeGroupsFixture);
const createsGroupOnce = async () =>
{
  const spy = vi.spyOn(nats.store, 'append');
  const input = { commandId: 'create-sales', groupId: 'sales', name: 'Sales' };
  const response = await request('POST', '/api/groups', input);
  const createdStatus = expect(response.statusCode);
  createdStatus.toBe(200);
  const groupReply = expect(response.json());
  groupReply.toMatchObject({ status: MemberReply.Appended, groupId: 'sales' });
  const firstWrite = expect(spy);
  firstWrite.toHaveBeenCalledTimes(1);
  const initialSequence = expect(spy.mock.calls[0]?.[0].expectedSequence);
  initialSequence.toBe(0);
  const replay = await request(actions.Write, groupsPath, input);
  const retry = expect(replay.json());
  retry.toEqual(response.json());
  const savedOnce = expect(spy);
  savedOnce.toHaveBeenCalledTimes(1);
  spy.mockRestore();
};
it('an owner creates a flat group with one durable event and retries the same command', createsGroupOnce);
const listsMembershipWithoutPrivateAccess = async () =>
{
  const groupCreated = expect((await request('POST', '/api/groups', { commandId: 'create-support', groupId: 'support', name: 'Support' }, 'idp-admin')).statusCode);
  groupCreated.toBe(200);
  const personAdded = expect((await request('POST', '/api/groups/support', { action: GroupAction.Add, commandId: 'add-bob', memberId: 'bob' }, 'idp-admin')).statusCode);
  personAdded.toBe(200);
  await runner.run(members);
  await runner.run(groups);
  const response = await request('GET', '/api/groups/support');
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const membership = expect(response.json());
  membership.toMatchObject({ rows: [{ groupId: 'support', name: 'Support', membershipSource: 'local',
    members: [{ memberId: 'bob', displayName: 'bob', membershipSource: 'local' }],
    access: { source: 'group_membership', conversationAccess: false, personalMemoryAccess: false } }] });
};
it('an admin adds a silo member and the list explains group membership without private-content rights', listsMembershipWithoutPrivateAccess);
const preservesDirectoryMembership = async () =>
{
  await appendAndAuthorise({
    subject: 'team-directory', type: MemberRecord.GroupCreated,
    data: { teamId: 'directory', name: 'Directory', createdBy: 'idp', membershipSource: 'identity_provider' },
  });
  await appendAndAuthorise({
    subject: 'team-directory', type: MemberRecord.GroupMemberAdded,
    data: { teamId: 'directory', memberId: 'bob', addedBy: 'idp', membershipSource: 'identity_provider' },
  });
  await runner.run(groups);
  const directory = expect(await savedGroup('/api/groups/directory'));
  directory.toMatchObject({ rows: [{ membershipSource: 'identity_provider', members: [{ membershipSource: 'identity_provider' }] }] });
  const managedRemoval = expect((await request('POST', '/api/groups/directory', { action: GroupAction.Remove, commandId: 'remove-directory', memberId: 'bob' })).statusCode);
  managedRemoval.toBe(403);
};
it('preserves supplied identity-provider membership and refuses local edits', preservesDirectoryMembership);
async function savedGroup(path: string)
{
  const response = await request(actions.Read, path);
  const original = messageJsonSchema.parse(response.json());
  groupsResponseSchema.parse(original);
  return original;
}

const rebuildsRemovedMembership = async () =>
{
  const localRemoval = expect((await request('POST', '/api/groups/support', { action: GroupAction.Remove, commandId: 'remove-bob', memberId: 'bob' })).statusCode);
  localRemoval.toBe(200);
  await runner.run(groups);
  for (const subject of ['team-support', 'team-sales']) {
    for await (const row of nats.store.readStream(subject)) {
      await auth.handler.handle(row.event, pgDb(dbs.queue));
    }
  }
  const lostAccess = expect((await auth.team('bob', 'support')).allowed);
  lostAccess.toBe(false);
  const rebuilt = await rebuildMembers(fga.apiUrl, 'acme', nats.reader, { verifyAgainst: auth.binding });
  const replayedLoss = expect((await rebuilt.team('bob', 'support')).allowed);
  replayedLoss.toBe(false);
  const directoryAccess = expect((await auth.team('bob', 'directory')).allowed);
  directoryAccess.toBe(true);
  const replayedDirectory = expect((await rebuilt.team('bob', 'directory')).allowed);
  replayedDirectory.toBe(true);
  const before = await savedGroup('/api/groups/support');
  await rebuildGroupProjection(pgDb(dbs.queue), nats.reader, createLogger('group-replay', { level: 'silent' }), { verify: true });
  const sameGroup = expect(await savedGroup('/api/groups/support'));
  sameGroup.toEqual(before);
};
it('rebuilds the same group view and OpenFGA membership after removal', rebuildsRemovedMembership);
const refusesInvalidGroupCommand = async (_name: string, sub: string, orgId: string, input: CreateGroupExample, code: number) =>
{
  const before = await nats.store.head();
  const refused = expect((await request('POST', '/api/groups', input, sub, orgId)).statusCode);
  refused.toBe(code);
  const noWrite = expect(await nats.store.head());
  noWrite.toBe(before);
};
it.each([
  ['non-admin', 'idp-bob', 'org-acme', { commandId: 'member-create', groupId: 'forbidden', name: 'No' }, 403],
  ['foreign silo', 'idp-owner', 'other', { commandId: 'foreign-create', groupId: 'forbidden', name: 'No' }, 403],
  ['hierarchy', 'idp-owner', 'org-acme', { commandId: 'nested-create', groupId: 'forbidden', name: 'No', parentId: 'support' }, 400],
  ['unsafe id', 'idp-owner', 'org-acme', { commandId: 'wild-create', groupId: '*', name: 'No' }, 400],
])('refuses %s without appending', refusesInvalidGroupCommand);
const refusesRevokedMembers = async () =>
{
  await appendAndAuthorise({
    subject: 'member-bob', type: MemberRecord.Removed, data: { memberId: 'bob', removedBy: 'owner' },
    apply: false,
  });
  const revokedMember = expect((await request('POST', '/api/groups/support', { action: GroupAction.Add, commandId: 'readd-inactive', memberId: 'bob' })).statusCode);
  revokedMember.toBe(403);
  await appendAndAuthorise({
    subject: 'member-admin', type: MemberRecord.RoleChanged,
    data: { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Member, changedBy: 'owner' },
    apply: false,
  });
  const formerAdmin = expect((await request('POST', '/api/groups', { commandId: 'revoked-admin', groupId: 'revoked', name: 'Revoked' }, 'idp-admin')).statusCode);
  formerAdmin.toBe(403);
};
it('refuses inactive targets and a revoked administrator before IAM catches up', refusesRevokedMembers);

const reconcilesGroupChange = async () =>
{
  const response = await request('GET', '/api/groups/sales/changes/create-sales');
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const receipt = expect(response.json());
  receipt.toMatchObject({ status: MemberReply.Appended, groupId: 'sales', projection: { content: 'current', iam: 'current' } });
};
it('reconciles an accepted command by its original change reference', reconcilesGroupChange);
const serialisesGroupCommands = async (same: boolean) =>
{
  const groupId = same ? matchingRace : opposingRace;
  const groupCreated = expect((await request('POST', '/api/groups', { commandId: `create-${groupId}`, groupId, name: groupId })).statusCode);
  groupCreated.toBe(200);
  const original = nats.store.readStream.bind(nats.store);
  let reads = 0;
  let release!: () => void;
  function captureRelease(resolve: () => void)
  {
    release = resolve;
  }
  const barrier = new Promise<void>(captureRelease);
  async function* readTogether(...args: Parameters<typeof original>)
  {
    const [subject, from, deadline] = args;
    if (subject !== `team-${groupId}` || reads >= 2) {
      yield* original(subject, from, deadline); return; }
    const rows: StoredEvent[] = [];
    for await (const row of original(subject, from, deadline)) rows.push(row);
    if (++reads === 2)
      release();
    await barrier;
    yield* rows;
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(readTogether);
  const initialId = `add-${groupId}`;
  const competingAction = same ? GroupAction.Add : GroupAction.Remove;
  const competingId = same ? initialId : `remove-${groupId}`;
  const commands = [
    { action: GroupAction.Add, commandId: initialId, memberId: 'owner' },
    { action: competingAction, commandId: competingId, memberId: 'owner' },
  ] as const;
  try {
    function sendCommand(body: (typeof commands)[number])
    {
      return request('POST', `/api/groups/${groupId}`, body);
    }
    const pendingResponses = commands.map(sendCommand);
    const responses = await Promise.all(pendingResponses);
    function responseCode(response: (typeof responses)[number])
    {
      return response.statusCode;
    }
    const codes = responses.map(responseCode);
    codes.sort();
    const responseCodes = expect(codes);
    responseCodes.toEqual(same ? [200, 200] : [200, 409]);
    const rows: StoredEvent[] = [];
    for await (const row of original(`team-${groupId}`)) rows.push(row);
    const eventCount = expect(rows);
    eventCount.toHaveLength(2);
    if (!same) {
      function isConflict(response: (typeof responses)[number])
      {
        return response.statusCode === 409;
      }
      const loserIndex = responses.findIndex(isConflict);
      const loser = commands[loserIndex]!;
      const retryStatus = expect((await request('POST', `/api/groups/${groupId}`, loser)).statusCode);
      retryStatus.toBe(200);
      const ordered: StoredEvent[] = [];
      for await (const row of original(`team-${groupId}`)) ordered.push(row);
      function eventType(row: (typeof ordered)[number])
      {
        return row.event.type;
      }
      const eventTypes = ordered.map(eventType);
      const expected = loser.action === GroupAction.Add
        ? ['team.created', 'team.member_removed', 'team.member_added']
        : ['team.created', 'team.member_added', 'team.member_removed'];
      const replayedTypes = expect(eventTypes);
      replayedTypes.toEqual(expected);
    }
  } finally { spy.mockRestore(); }
};
it.each([false, true])('serialises racing membership commands on one group stream (same command: %s)', serialisesGroupCommands);
const refusesUnavailableOrForeignAuthority = async () =>
{
  await appendAndAuthorise({
    subject: 'team-foreign', type: MemberRecord.GroupCreated,
    data: { teamId: 'foreign', name: 'Foreign', createdBy: 'owner' }, apply: false, silo: 'other',
  });
  const before = await nats.store.head();
  const foreignAction = expect((await request('POST', '/api/groups/foreign', { action: GroupAction.Add, commandId: 'foreign-add', memberId: 'owner' })).statusCode);
  foreignAction.toBe(503);
  const noWrite = expect(await nats.store.head());
  noWrite.toBe(before);
  await fga.pause();
  try {
    const offlineStatus = expect((await request(actions.Read)).statusCode);
    offlineStatus.toBe(503);
  } finally {
    await fga.resume();
  }
};
it('fails closed when IAM is unavailable and when the same group id belongs to a foreign silo', refusesUnavailableOrForeignAuthority);
const usesExistingPayingGroupCeiling = async () =>
{
  const { BudgetActor } = await import('@opencrane/models/budget-actor');
  const { payingGroupAuthority } = await import('@opencrane/people/paying-group');
  const created = expect((await request('POST', '/api/groups', { commandId: 'create-finance', groupId: 'finance', name: 'Finance' })).statusCode);
  created.toBe(200);
  const added = expect((await request('POST', '/api/groups/finance', { action: GroupAction.Add, commandId: 'join-finance', memberId: 'owner' })).statusCode);
  added.toBe(200);
  for await (const row of nats.store.readStream('team-finance')) await auth.handler.handle(row.event, pgDb(dbs.queue));
  await runner.run(groups);
  const payingSource = expect(await savedGroup('/api/groups/finance'));
  payingSource.toMatchObject({ rows: [{ payingGroupId: 'finance' }] });
  const fresh = await payingGroupAuthority(nats.store, 'acme', 'owner', 'finance',
    { binding: auth.binding });
  const actor = new BudgetActor(nats.store, 'acme');
  await actor.start(2000, 20000, 'personal-default');
  const ceiling = { scope: BudgetScope.PayingGroup, scopeId: 'finance', ceilingCents: 0, setBy: 'owner' };
  const configured = await actor.configure(ceiling);
  const configuredStatus = expect(configured.status);
  configuredStatus.toBe('appended');
  const overLimit = expect(actor.beginCall({ model: 'gpt-6-luna', payingGroupId: 'finance', priceTableId, computerId: 'computer', assistantId: 'assistant', requesterId: 'owner', conversationId: 'conversation', turnId: 'turn', threadId: 'thread', contextDigest: 'a'.repeat(64) }, fresh));
  await overLimit.rejects.toThrow('Paying group spending cap reached');
  const defaultPayer = expect(actor.state.defaultPayingGroupId);
  defaultPayer.toBe('personal-default');
  const reservations = expect(actor.state.reservations);
  reservations.toHaveLength(0);
};
it('links a created group to the existing paying-group ceiling without changing the personal default', usesExistingPayingGroupCeiling);
const refusesUntrustedOrAlteredRequests = async () =>
{
  const cookie = `${config.cookieName}=${encodeSession(config, { sub: 'idp-owner', orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000 })}`;
  const input = { commandId: 'create-sales', groupId: 'sales', name: 'Sales' };
  const before = await nats.store.head();
  const anonymous = expect((await app.inject({ method: 'GET', url: '/api/groups' })).statusCode);
  anonymous.toBe(401);
  const foreignOrigin = expect((await app.inject({ method: 'POST', url: '/api/groups', payload: input, headers: { cookie, origin: 'https://foreign.test' } })).statusCode);
  foreignOrigin.toBe(403);
  const changedCommand = expect((await request('POST', '/api/groups', { ...input, name: 'Different' })).statusCode);
  changedCommand.toBe(409);
  const changedAction = expect((await request('POST', '/api/groups', { ...input, action: GroupAction.Remove })).statusCode);
  changedAction.toBe(400);
  const changedGroup = expect((await request('POST', '/api/groups/sales', { action: GroupAction.Add, groupId: 'finance', commandId: 'override', memberId: 'owner' })).statusCode);
  changedGroup.toBe(400);
  const longName = expect((await request('POST', '/api/groups', { ...input, name: 'a'.repeat(201) })).statusCode);
  longName.toBe(400);
  const nulName = expect((await request('POST', '/api/groups', { commandId: 'nul-name', groupId: 'nul-name', name: 'Sales\u0000' })).statusCode);
  nulName.toBe(400);
  const noWrite = expect(await nats.store.head());
  noWrite.toBe(before);
};
it('requires the verified session and Origin and refuses altered command bodies', refusesUntrustedOrAlteredRequests);
const replaysDistinctGroupGrants = async () =>
{
  const { grantStream } = await import('@opencrane/authz/members');
  await appendAndAuthorise({
    subject: 'assistant-shared', type: AssistantEventType.Created,
    data: { assistantId: 'shared', ownerId: 'finance', kind: AssistantKind.Team },
  });
  await appendAndAuthorise({
    subject: grantStream('assistant', 'shared'), type: GrantEventType.Given,
    data: { resourceType: assistantResource, resourceId: 'shared', granteeId: 'finance', granteeKind: GranteeKind.Team, grantedBy: 'owner' },
  });
  await runner.run(groups);
  const before = await savedGroup('/api/groups/finance');
  const grantSources = expect(before);
  grantSources.toMatchObject({ rows: [{ access: { grants: [
    { resourceType: assistantResource, resourceId: 'shared', relation: 'acts_for' },
    { resourceType: assistantResource, resourceId: 'shared', relation: 'use' },
  ] } }] });
  await rebuildGroupProjection(pgDb(dbs.queue), nats.reader, createLogger('group-replay', { level: 'silent' }), { verify: true });
  const rebuiltGroup = expect(await savedGroup('/api/groups/finance'));
  rebuiltGroup.toEqual(before);
};
it('keeps assistant authority and a resource grant distinct through group replay', replaysDistinctGroupGrants);

function resolveMemberId(_silo: string, _issuer: string, subject: string)
{
  const memberId = subject.replace('idp-', '');
  return Promise.resolve(memberId);
}

function appendIdentity(memberId: string, type: string, data: EventPayload, apply = false)
{
  return appendAndAuthorise({
    subject: `member-${memberId}`, type, data, apply,
  });
}

function checkEmail(sub = identityAccount, orgId = organisation, origin = siteOrigin,
  payload: InvitationAddress = { email: 'invitee@example.test' })
{
  const cookie = encodeSession(config, { sub, orgId, roles: ['admin'],
    authTime: 1790856000, exp: 2000000000 });
  return app.inject({ method: 'POST', url: '/api/invitations/identity',
    payload: JSON.stringify(payload), headers: {
      'content-type': 'application/json', origin, cookie: `${config.cookieName}=${cookie}`,
    } });
}
async function acceptsEmailWithoutClaimingIdentity()
{
  const before = await nats.store.head();
  for (const email of ['invitee@example.test', 'unknown@example.test']) {
    const response = await checkEmail('idp-identity-owner', 'org-acme',
      'https://app.example.test', { email });
    const statusCode = expect(response.statusCode);
    statusCode.toBe(200);
    const cachePolicy = expect(response.headers['cache-control']);
    cachePolicy.toBe('no-store');
    const confirmationLater = expect(response.json());
    confirmationLater.toEqual({
      status: AdmissionReply.ConfirmLater, email,
      message: 'The person is confirmed when they accept the invitation.',
    });
  }
  const originalPosition = expect(await nats.store.head());
  originalPosition.toBe(before);
}
it('accepts an email without claiming existence, verification or organisation membership',
  acceptsEmailWithoutClaimingIdentity);

async function rejectsUntrustedRequests()
{
  await appendIdentity('member', 'member.joined', { memberId: 'member', email: 'member@example.test',
    displayName: 'Member', role: MemberRole.Member }, true);
  for (const args of [['idp-member'], ['pending'], ['idp-identity-owner', 'another-org'],
    ['idp-identity-owner', 'org-acme', 'https://foreign.test']] as const) {
    const forbidden = expect((await checkEmail(...args)).statusCode);
    forbidden.toBe(403);
  }
  const suppliedMember = expect((await checkEmail('idp-identity-owner', 'org-acme', 'https://app.example.test',
    { email: 'invitee@example.test', memberId: 'client-choice' })).statusCode);
  suppliedMember.toBe(400);
  for (const email of ['invalid', `${'a'.repeat(255)}@example.test`]) {
    const response = await checkEmail('idp-identity-owner', 'org-acme',
      'https://app.example.test', { email });
    const invalidAddress = expect(response.statusCode);
    invalidAddress.toBe(400);
  }
  const oversized = await checkEmail('idp-identity-owner', 'org-acme',
    'https://app.example.test', { email: 'invitee@example.test', extra: 'a'.repeat(1024) });
  const oversizedStatus = expect(oversized.statusCode);
  oversizedStatus.toBe(413);
  const anonymous = await app.inject({ method: 'POST', url: '/api/invitations/identity',
    payload: { email: 'invitee@example.test' } });
  const anonymousStatus = expect(anonymous.statusCode);
  anonymousStatus.toBe(401);
}
it('refuses stale elevated cookies, absent membership, foreign organisation and Origin',
  rejectsUntrustedRequests);

async function refusesMissingOrigin()
{
  const cookie = encodeSession(config, { sub: 'idp-identity-owner', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  const response = await app.inject({ method: 'POST', url: '/api/invitations/identity',
    payload: { email: 'invitee@example.test' }, headers: {
      cookie: `${config.cookieName}=${cookie}`,
    } });
  const missingOrganisation = expect(response.statusCode);
  missingOrganisation.toBe(403);
}
it('refuses the invitation email request when Origin is missing', refusesMissingOrigin);

async function refusesWhenOrganisationIsNotConfigured()
{
  const unconfigured = testAuthConfig({ expectedOrgId: undefined });
  const invitationEmail = { silo: 'acme', store: nats.store, binding: auth.binding,
    feed: { memberId: resolveMemberId } };
  const unconfiguredApp = buildServer(unconfigured, { invitationEmail });
  const cookie = encodeSession(unconfigured, { sub: 'idp-identity-owner', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  try {
    const response = await unconfiguredApp.inject({ method: 'POST', url: '/api/invitations/identity',
      payload: { email: 'invitee@example.test' }, headers: {
        origin: 'https://app.example.test',
        cookie: `${unconfigured.cookieName}=${cookie}`,
      } });
    const missingIdentity = expect(response.statusCode);
    missingIdentity.toBe(403);
  } finally {
    await unconfiguredApp.close();
  }
}
it('refuses the invitation email request when no organisation is configured',
  refusesWhenOrganisationIsNotConfigured);

async function refusesCallerWithoutMemberId()
{
  const originalReadStream = nats.store.readStream.bind(nats.store);
  async function* readStreamWithoutMissingMemberId(
    subject: string,
    fromSequence?: number,
    deadline?: number,
  )
  {
    if (subject === undefinedSubject) {
      throw new Error('A missing member id must not be used as a stream id');
    }
    yield* originalReadStream(subject, fromSequence, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(readStreamWithoutMissingMemberId);
  function noMemberId()
  {
    return Promise.resolve(undefined);
  }
  const invitationEmail = { silo: 'acme', store: nats.store,
    binding: auth.binding, feed: { memberId: noMemberId } };
  const noMemberApp = buildServer(config, { invitationEmail });
  const cookie = encodeSession(config, { sub: 'unbound-person', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  try {
    const response = await noMemberApp.inject({ method: 'POST', url: '/api/invitations/identity',
      payload: { email: 'invitee@example.test' }, headers: {
        origin: 'https://app.example.test',
        cookie: `${config.cookieName}=${cookie}`,
      } });
    const deniedAdmin = expect(response.statusCode);
    deniedAdmin.toBe(403);
  } finally {
    readStreamSpy.mockRestore();
    await noMemberApp.close();
  }
}
it('refuses a signed-in person without a member id', refusesCallerWithoutMemberId);

async function refusesWhenOpenFgaDeniesAnEventAdmin()
{
  const emptyBinding = await createStore(fga.apiUrl, 'acme', 'invitation-email-empty');
  const invitationEmail = { silo: 'acme', store: nats.store, binding: emptyBinding,
    feed: { memberId: resolveMemberId } };
  const deniedApp = buildServer(config, { invitationEmail });
  const cookie = encodeSession(config, { sub: 'idp-identity-owner', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  try {
    const response = await deniedApp.inject({ method: 'POST', url: '/api/invitations/identity',
      payload: { email: 'invitee@example.test' }, headers: {
        origin: 'https://app.example.test',
        cookie: `${config.cookieName}=${cookie}`,
      } });
    const removedCaller = expect(response.statusCode);
    removedCaller.toBe(403);
  } finally {
    await deniedApp.close();
  }
}
it('refuses an event Admin when OpenFGA denies the admin relation',
  refusesWhenOpenFgaDeniesAnEventAdmin);
function admissionForInvitee()
{
  const account = { issuer: config.issuerUrl, sub: 'invitee' };
  return deriveAdmission(nats.store, 'acme', account, new Date(), performance.now() + 10_000);
}
async function keepsAdmissionsSeparate()
{
  const firstResult = await admissionForInvitee();
  if (!('memberId' in firstResult))
    throw new Error('Expected a new admission');
  const first = firstResult.memberId;
  const invited = { memberId: 'legacy', email: 'invitee@example.test', role: MemberRole.Member,
    invitedBy: 'owner', invitationId: 'legacy-invite',
    invitedIdentity: { issuer: config.issuerUrl, sub: 'invitee' },
    expiresAt: '2099-01-01T00:00:00Z' };
  for (const subjects of [['different-person', 'invitee'], ['invitee', 'different-person']]) {
    const memberId = subjects.join('-');
    for (const sub of subjects) {
      await appendIdentity(memberId, 'member.invited', { ...invited, memberId,
        invitedIdentity: { issuer: config.issuerUrl, sub } });
    }
    const beforeBinding = expect(await admissionForInvitee());
    beforeBinding.toEqual({ status: AdmissionReply.Mismatch });
    await appendIdentity(memberId, 'member.removed', { memberId, removedBy: 'owner' });
  }
  await appendIdentity('legacy', 'member.invited', invited);
  const legacyInvitation = expect(await admissionForInvitee());
  legacyInvitation.toMatchObject({ memberId: 'legacy', membership: 'pending' });
  await appendIdentity('legacy', 'member.joined', { memberId: 'legacy', email: invited.email,
    displayName: 'Invitee', role: MemberRole.Member });
  const existingMember = expect(await admissionForInvitee());
  existingMember.toMatchObject({ memberId: 'legacy', membership: 'joined' });
  await appendIdentity('duplicate', 'member.invited', { ...invited, memberId: 'duplicate' });
  const competingMembers = expect(await admissionForInvitee());
  competingMembers.toEqual({ status: AdmissionReply.Ambiguous });
  await appendIdentity('duplicate', 'member.removed', { memberId: 'duplicate', removedBy: 'owner' });
  await appendIdentity('legacy', 'member.removed', { memberId: 'legacy', removedBy: 'owner' });
  const initialAdmission = expect(await admissionForInvitee());
  initialAdmission.toMatchObject({ memberId: first, memberSequence: 0 });
  await appendIdentity(first, 'member.invited', { ...invited, memberId: first });
  await appendIdentity(first, 'member.removed', { memberId: first, removedBy: 'owner' });
  const nextResult = await admissionForInvitee();
  if (!('memberId' in nextResult))
    throw new Error('Expected the next admission');
  const next = nextResult.memberId;
  const newerAdmission = expect(next);
  newerAdmission.not.toBe(first);
  const reassigned = expect(await admissionForInvitee());
  reassigned.toMatchObject({ memberId: next, memberSequence: 0 });
  await appendIdentity(next, 'member.invited', { ...invited, memberId: next,
    invitedIdentity: { issuer: config.issuerUrl, sub: 'different-person' } });
  const wrongIdentity = expect(await admissionForInvitee());
  wrongIdentity.toEqual({ status: AdmissionReply.Mismatch });
}
it('uses older bound ids and skips removed admissions when deriving the next id',
  keepsAdmissionsSeparate);
async function refusesWrongSiloAndMissingServices()
{
  const invitationEmail = { silo: 'foreign', store: nats.store, binding: auth.binding,
    feed: { memberId: resolveMemberId } };
  const wrongSilo = buildServer(config, { invitationEmail });
  const missingServices = buildServer(config);
  const cookie = encodeSession(config, { sub: 'idp-identity-owner', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  const input = { method: 'POST' as const, url: '/api/invitations/identity',
    payload: { email: 'invitee@example.test' }, headers: {
      origin: 'https://app.example.test', cookie: `${config.cookieName}=${cookie}`,
    } };
  const before = await nats.store.head();
  try {
    const wrongOrganisation = expect((await wrongSilo.inject(input)).statusCode);
    wrongOrganisation.toBe(403);
    const unavailableStatus = expect((await missingServices.inject(input)).statusCode);
    unavailableStatus.toBe(503);
    const originalPosition = expect(await nats.store.head());
    originalPosition.toBe(before);
  } finally {
    await wrongSilo.close();
    await missingServices.close();
  }
}
it('refuses a mismatched silo and reports missing services as unavailable',
  refusesWrongSiloAndMissingServices);

async function reportsBrokenAccessAsUnavailable()
{
  function brokenMemberId(): Promise<string | undefined>
  {
    return Promise.reject(new Error('private-provider-error'));
  }
  const invitationEmail = { silo: 'acme', store: nats.store, binding: auth.binding,
    feed: { memberId: brokenMemberId } };
  const errorApp = buildServer(config, { invitationEmail });
  const cookie = encodeSession(config, { sub: 'idp-identity-owner', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  const input = { method: 'POST' as const, url: '/api/invitations/identity',
    payload: { email: 'invitee@example.test' }, headers: {
      origin: 'https://app.example.test', cookie: `${config.cookieName}=${cookie}`,
    } };
  const before = await nats.store.head();
  try {
    const response = await errorApp.inject(input);
    const statusCode = expect(response.statusCode);
    statusCode.toBe(503);
    const failure = expect(response.json());
    failure.toEqual({ status: MemberReply.Unavailable });
    const originalPosition = expect(await nats.store.head());
    originalPosition.toBe(before);
  } finally {
    await errorApp.close();
  }
}
it('reports an access-check error as unavailable without claims about the person',
  reportsBrokenAccessAsUnavailable);

async function timesOutSlowAccessWithoutIdentityClaims()
{
  let release!: (memberId: string) => void;
  function captureRelease(resolve: (memberId: string) => void)
  {
    release = resolve;
  }
  const waiting = new Promise<string>(captureRelease);
  function slowMemberId()
  {
    return waiting;
  }
  const invitationEmail = { silo: 'acme', store: nats.store, binding: auth.binding,
    feed: { memberId: slowMemberId } };
  const slowApp = buildServer(config, { invitationEmail });
  const cookie = encodeSession(config, { sub: 'idp-identity-owner', orgId: 'org-acme',
    roles: ['admin'], authTime: 1790856000, exp: 2000000000 });
  const input = { method: 'POST' as const, url: '/api/invitations/identity',
    payload: { email: 'invitee@example.test' }, headers: {
      origin: 'https://app.example.test', cookie: `${config.cookieName}=${cookie}`,
    } };
  const before = await nats.store.head();
  try {
    const response = await slowApp.inject(input);
    const statusCode = expect(response.statusCode);
    statusCode.toBe(503);
    const failure = expect(response.json());
    failure.toEqual({ status: MemberReply.Unavailable });
    const originalPosition = expect(await nats.store.head());
    originalPosition.toBe(before);
  } finally {
    release('identity-owner');
    await slowApp.close();
  }
}
it('times out a slow access read without appending or returning identity claims',
  timesOutSlowAccessWithoutIdentityClaims);

async function deniesRemovedManager()
{
  await appendIdentity('identity-owner', 'member.removed', { memberId: 'identity-owner', removedBy: 'admin' });
  const response = await checkEmail();
  const statusCode = expect(response.statusCode);
  statusCode.toBe(403);
  const refusal = expect(response.json());
  refusal.toEqual({ status: MemberReply.Refused });
}
it('removal refuses the email check while the identity mapping and IAM still grant admin access',
  deniesRemovedManager);

async function refusesAdmissionLimits()
{
  const account = { issuer: config.issuerUrl, sub: 'limited-invitee' };
  for (let number = 0; number < 20; number++) {
    const result = await deriveAdmission(nats.store, 'acme', account, new Date(),
    performance.now() + 10_000);
    if (!('memberId' in result))
      throw new Error('Expected an unused admission');
    await appendIdentity(result.memberId, 'member.removed',
      { memberId: result.memberId, removedBy: 'owner' });
  }
  const before = await nats.store.head();
  const result = await deriveAdmission(nats.store, 'acme', account, new Date(),
    performance.now() + 10_000);
  const rejectedLimit = expect(result);
  rejectedLimit.toEqual({ status: AdmissionReply.Limit });
  const originalPosition = expect(await nats.store.head());
  originalPosition.toBe(before);
}
it('refuses a twenty-first admission without reusing a removed member stream', refusesAdmissionLimits);

async function refusesIncompleteAdmissionHistory()
{
  const fixture = { ...event('bulk-member', 'member-bulk', 'member.removed'), silo: 'acme',
    data: { memberId: 'bulk', removedBy: 'owner' } };
  async function* bulkHistory()
  {
    for (let index = 1; index <= 10_001; index++) {
      const storedEvent = { event: fixture, sequence: index };
      yield await Promise.resolve(storedEvent);
    }
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(bulkHistory);
  try {
    const pending = admissionForInvitee();
    const incompleteStream = expect(pending);
    await incompleteStream.rejects.toThrow('Identity history unavailable');
  } finally {
    spy.mockRestore();
  }
  await appendAndAuthorise({
    subject: 'member-foreign-admission', type: MemberRecord.Removed,
    data: { memberId: 'foreign-admission', removedBy: 'owner' }, apply: false, silo: 'foreign',
  });
  const interruptedRead = expect(admissionForInvitee());
  await interruptedRead.rejects.toThrow('Identity history unavailable');
}
it('refuses an incomplete member search and member events from another silo',
  refusesIncompleteAdmissionHistory);
