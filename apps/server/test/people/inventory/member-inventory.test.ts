import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AssistantGrantResource, AssistantKind } from '@opencrane/events-agents/kinds';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import { PrincipalKind } from '@opencrane/events-envelope';
import { GrantSource, GranteeKind } from '@opencrane/events-grants/recipients';
import { MemberRole } from '@opencrane/events-people-membership';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { conversations } from '@opencrane/projections/conversations';
import { members } from '@opencrane/projections/members';
import { routines } from '@opencrane/projections/routines';
import { computers } from '@opencrane/projections/computers';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildMemberProjection } from '@opencrane/projections/rebuild';
import { messageJsonSchema } from '@opencrane/protocol-json';
import {
  memberAccessSchema, memberDepartureSchema, toolAccessExplanationSchema,
} from '@opencrane/protocol-people-inventory';
import { buildServer } from '../../../src/server.ts';
import { memberInventory } from '@opencrane/people/inventory';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { MemberReply } from '../wire/membership.ts';
import type { ExplanationRequest } from './explanation.types.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

// Keep the legacy resource names explicit. A missing grant must not turn into access.
const assistantResource = 'assistant';
const individualTool = 'mcp_tool';
const unsupportedMemory = 'memory';
const revokedBeforeUpgrade = 'upgrade-revoked';
const grantedBeforeUpgrade = 'upgrade-granted';

// These expectations are independent of the server's version checks.
const absentHistory = 'absent_on_version';
const unsupportedHistory = 'unsupported_history';
const organisation = 'org-acme';
const departureSection = 'departure';
const reviewer = 'owner';
const reviewedMember = 'bob';
const config = testAuthConfig({ expectedOrgId: organisation });
const unavailablePermission = { status: MemberReply.Unavailable, allowed: false as const,
  error: new Error('IAM unavailable') };
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let app: ReturnType<typeof buildServer>;
let auth: ReturnType<typeof memberAuthorisation>;
let runner: ProjectionRunner;
let counter = 0;
let options: GroupOptions;
async function append(subject: string, type: string, data: EventPayload, apply = true)
{
  const record = { ...event(`inventory-${++counter}`, subject, type), silo: 'acme', data };
  const command = { event: record, expectedSequence: await nats.store.head(subject) };
  const appendResult = expect((await nats.store.append(command)).status);
  appendResult.toBe('appended');
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
  return record;
}
async function project()
{
  for (const projection of [members, conversations, computers]) await runner.run(projection);
  const routinePosition = await nats.store.head('routine-*');
  if (routinePosition > await runner.checkpoint(routines))
    await runner.run(routines);
}
function request(
  section: string, sub = reviewer, orgId = organisation, memberId = reviewedMember,
)
{
  const session = { sub, orgId, roles: ['owner'], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ method: 'GET', url: `/api/members/${memberId}/${section}`, headers });
}
async function readInventory(section: string, memberId: string)
{
  const response = await request(section, 'owner', 'org-acme', memberId);
  const requestedStatus = expect(response.statusCode);
  requestedStatus.toBe(200);
  if (section === departureSection)
    return memberDepartureSchema.parse(response.json());
  return memberAccessSchema.parse(response.json());
}
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  const binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  runner = new ProjectionRunner(db, nats.reader, createLogger('inventory-test'));
  for (const projection of [members, routines, conversations, computers]) await runner.initialise(projection);
  for (const [memberId, role] of [['owner', 'owner'], ['admin', 'admin'], ['bob', 'member']]) {
    await append(`member-${memberId}`, 'member.joined', {
      memberId, role, email: `${memberId}@example.test`, displayName: memberId,
    });
  }
  await project();
  function memberId(_silo: string, _issuer: string, subject: string)
  {
    return Promise.resolve(subject);
  }
  const memberReads = { silo: 'acme', store: nats.store, db, binding, feed: { memberId } };
  options = memberReads;
  app = buildServer(config, { memberReads });
}
async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
beforeAll(initialise, 120_000);
afterAll(close);
afterEach(vi.restoreAllMocks);

async function emptyReview()
{
  const response = await request('departure');
  const departureStatus = expect(response.statusCode);
  departureStatus.toBe(200);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const emptyDeparture = expect(response.json());
  emptyDeparture.toMatchObject({ complete: true, unavailableSections: [],
    accessLost: [], ownedSharedWork: [], personalComputer: [],
    routines: { status: absentHistory },
    personalConnections: { status: absentHistory },
    retainedHistory: { count: 0, firstAt: null, lastAt: null }, permissions: { remove: true } });
  const before = await nats.store.head();
  const accessResponse = await request('access');
  const emptyAccess = expect(accessResponse.json());
  emptyAccess.toMatchObject({ complete: true, rows: [] });
  const unchangedPosition = expect(await nats.store.head());
  unchangedPosition.toBe(before);
}
it('distinguishes a checked empty inventory from version absences without saving events', emptyReview);

async function refusesReaders()
{
  for (const section of ['access', 'departure']) {
    const nonAdmin = expect((await request(section, 'bob')).statusCode);
    nonAdmin.toBe(403);
    const wrongOrganisation = expect((await request(section, 'owner', 'foreign')).statusCode);
    wrongOrganisation.toBe(403);
    const spy = vi.spyOn(auth, 'check');
    spy.mockResolvedValueOnce(unavailablePermission);
    const offlineStatus = expect((await request(section)).statusCode);
    offlineStatus.toBe(503);
    spy.mockRestore();
  }
}
it('requires current Owner/Admin events and available OpenFGA despite an elevated cookie', refusesReaders);

async function readDeparture(memberId: string)
{
  const body = await readInventory('departure', memberId);
  return memberDepartureSchema.parse(body);
}

async function refusesUnrebuiltUpgrade(revoked: boolean)
{
  const memberId = revoked ? revokedBeforeUpgrade : grantedBeforeUpgrade;
  const resourceId = memberId;
  await append(`member-${memberId}`, 'member.joined', {
    memberId, role: MemberRole.Member, email: `${memberId}@example.test`, displayName: memberId,
  });
  await append(grantStream(AssistantGrantResource.Model, resourceId), 'grant.given', {
    resourceType: AssistantGrantResource.Model, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, grantedBy: 'owner',
  });
  let pendingRevocation: Awaited<ReturnType<typeof append>> | undefined;
  if (revoked) {
    pendingRevocation = await append(grantStream(AssistantGrantResource.Model, resourceId), 'grant.revoked', {
      resourceType: AssistantGrantResource.Model, resourceId, granteeKind: GranteeKind.Member,
      granteeId: memberId, revokedBy: 'owner',
    }, false);
  }
  await project();
  // Preserve the old worker checkpoint, as an upgrade does when adding an empty index.
  await options.db.query('DROP TABLE inventory_inputs');
  await options.db.query('DROP TABLE IF EXISTS inventory_inputs_backfill');
  await runner.initialise(members);
  try {
    await append(grantStream(AssistantGrantResource.Model, `unrelated-${memberId}`), 'grant.given', {
      resourceType: AssistantGrantResource.Model, resourceId: `unrelated-${memberId}`, granteeKind: GranteeKind.Member,
      granteeId: 'someone-else', grantedBy: 'owner',
    });
    await project();
    const review = await readDeparture(memberId);
    const availableReview = expect(review.complete);
    availableReview.toBe(false);
    const missingSections = expect(review.unavailableSections);
    missingSections.toContain('inventory_index');
    const removalPermission = expect(review.permissions.remove);
    removalPermission.toBe(false);
    const routineAvailability = expect(review.routines.status);
    routineAvailability.toBe('unavailable');

    await rebuildMemberProjection(pgDb(dbs.queue), nats.reader, createLogger('upgrade-rebuild'));
    const rebuilt = await readDeparture(memberId);
    if (pendingRevocation) {
      const rebuiltReview = expect(rebuilt.complete);
      rebuiltReview.toBe(false);
      const rebuiltMissingSections = expect(rebuilt.unavailableSections);
      rebuiltMissingSections.toContain('grants');
      const rebuiltLostAccess = expect(rebuilt.accessLost);
      rebuiltLostAccess.toEqual([]);
      await auth.handler.handle(pendingRevocation, pgDb(dbs.queue));
      const serialReview = expect(await readDeparture(memberId));
      serialReview
        .toMatchObject({ complete: true, accessLost: [] });
    } else {
      const retainedReview = expect(rebuilt);
      retainedReview.toMatchObject({ complete: true, accessLost: [{ resourceId }] });
    }
  } finally {
    await rebuildMemberProjection(pgDb(dbs.queue), nats.reader, createLogger('upgrade-cleanup'));
    if (pendingRevocation)
      await auth.handler.handle(pendingRevocation, pgDb(dbs.queue));
  }
}
it.each([false, true])('refuses an unrebuilt upgrade index: pending revocation %s',
  refusesUnrebuiltUpgrade);

async function checksMemoryGrant(resourceType: string)
{
  const memberId = `checked-${resourceType}`;
  const resourceId = `${memberId}-scope`;
  const subject = grantStream(resourceType, resourceId);
  const member = { memberId, role: MemberRole.Member, email: 'memory@example.test',
    displayName: 'Memory reader' };
  await append(`member-${memberId}`, 'member.joined', member);
  const grant = { resourceType, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, grantedBy: 'owner' };
  const given = await append(subject, 'grant.given', grant, false);
  await project();
  const pending = await readDeparture(memberId);
  const pendingReview = expect(pending.complete);
  pendingReview.toBe(false);
  const pendingPermission = expect(pending.permissions.remove);
  pendingPermission.toBe(false);
  const pendingSections = expect(pending.unavailableSections);
  pendingSections.toContain('grants');

  await auth.handler.handle(given, pgDb(dbs.queue));
  const applied = await readDeparture(memberId);
  const appliedSections = expect(applied.unavailableSections);
  appliedSections.toEqual([]);
  const appliedReview = expect(applied.complete);
  appliedReview.toBe(true);
  const appliedPermission = expect(applied.permissions.remove);
  appliedPermission.toBe(true);
  const expectedAccess = { resourceType, resourceId, relation: 'use',
    eligibility: { person: 'allowed' },
    sources: [{ granteeKind: GranteeKind.Member, granteeId: memberId }] };
  const appliedResources = expect(applied.accessLost);
  appliedResources.toMatchObject([expectedAccess]);

  const use = vi.spyOn(auth, 'use');
  use.mockResolvedValue(unavailablePermission);
  const unavailable = await readDeparture(memberId);
  const incompleteAccess = expect(unavailable.complete);
  incompleteAccess.toBe(false);
  const incompletePermission = expect(unavailable.permissions.remove);
  incompletePermission.toBe(false);
  const incompleteSections = expect(unavailable.unavailableSections);
  incompleteSections.toContain('permissions');
  use.mockRestore();

  const revocation = { resourceType, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, revokedBy: 'owner' };
  const revoked = await append(subject, 'grant.revoked', revocation, false);
  await project();
  const removing = await readDeparture(memberId);
  const removingReview = expect(removing.complete);
  removingReview.toBe(false);
  const removingPermission = expect(removing.permissions.remove);
  removingPermission.toBe(false);
  const removingSections = expect(removing.unavailableSections);
  removingSections.toContain('grants');
  await auth.handler.handle(revoked, pgDb(dbs.queue));
  const removed = await readDeparture(memberId);
  const removedReview = expect(removed.complete);
  removedReview.toBe(true);
  const removedAccess = expect(removed.accessLost);
  removedAccess.toEqual([]);
}
it.each(['memory_read', 'memory_write'])(
  'checks Memory grant permissions and waits for grant and revocation receipts: %s',
  checksMemoryGrant);

async function waitsForGrantRevocation()
{
  const memberId = 'revoked-grant';
  const resourceId = 'revoked-model';
  await append(`member-${memberId}`, 'member.joined', {
    memberId, role: MemberRole.Member, email: 'revoked@example.test', displayName: 'Revoked grant',
  });
  await append(grantStream(AssistantGrantResource.Model, resourceId), 'grant.given', {
    resourceType: AssistantGrantResource.Model, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, grantedBy: 'owner',
  });
  await project();
  const initial = await readInventory('departure', memberId);
  const initialReview = expect(initial);
  initialReview.toMatchObject({ complete: true, accessLost: [{ resourceId }] });

  const revocation = await append(grantStream(AssistantGrantResource.Model, resourceId), 'grant.revoked', {
    resourceType: AssistantGrantResource.Model, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, revokedBy: 'owner',
  }, false);
  await project();
  const beforeGrant = expect(await auth.use('person', memberId, 'model', resourceId));
  beforeGrant
    .toMatchObject({ allowed: true });
  for (const section of ['access', 'departure']) {
    const body = await readInventory(section, memberId);
    const initialResult = expect(body.complete);
    initialResult.toBe(false);
    const initialSections = expect(body.unavailableSections);
    initialSections.toContain('grants');
  }

  await auth.handler.handle(revocation, pgDb(dbs.queue));
  const afterGrant = expect(await auth.use('person', memberId, 'model', resourceId));
  afterGrant
    .toMatchObject({ allowed: false });
  const access = await readInventory('access', memberId);
  const grantedAccess = expect(access);
  grantedAccess.toMatchObject({ complete: true, unavailableSections: [], rows: [] });
  const departure = await readInventory('departure', memberId);
  const departureReview = expect(departure);
  departureReview.toMatchObject({ complete: true, unavailableSections: [], accessLost: [] });
}
it('keeps both inventories incomplete until a grant revocation is applied', waitsForGrantRevocation);

async function waitsForGroupRemoval()
{
  const memberId = 'removed-group';
  const teamId = 'last-group';
  const resourceId = 'group-model';
  const assistantId = 'last-group-helper';
  await append(`member-${memberId}`, 'member.joined', {
    memberId, role: MemberRole.Member, email: 'group@example.test', displayName: 'Removed group',
  });
  await append(`team-${teamId}`, 'team.created', {
    teamId, name: 'Last group', createdBy: 'owner',
  });
  await append(`team-${teamId}`, 'team.member_added', {
    teamId, memberId, addedBy: 'owner',
  });
  await append(`assistant-${assistantId}`, 'assistant.created', {
    assistantId, kind: AssistantKind.Team, ownerId: teamId, name: 'Last group helper',
  });
  await append(grantStream(AssistantGrantResource.Model, resourceId), 'grant.given', {
    resourceType: AssistantGrantResource.Model, resourceId, granteeKind: GranteeKind.Team,
    granteeId: teamId, grantedBy: 'owner',
  });
  await project();
  const initial = await readInventory('departure', memberId);
  const initialReview = expect(initial);
  initialReview.toMatchObject({ complete: true, accessLost: [
    { resourceId }, { resourceId: assistantId },
  ] });

  const removal = await append(`team-${teamId}`, 'team.member_removed', {
    teamId, memberId, removedBy: 'owner',
  }, false);
  await project();
  const originalTeam = expect(await auth.team(memberId, teamId));
  originalTeam.toMatchObject({ allowed: true });
  const originalGrant = expect(await auth.use('person', memberId, 'model', resourceId));
  originalGrant
    .toMatchObject({ allowed: true });
  const originalAssistant = expect(await auth.actsFor(memberId, assistantId));
  originalAssistant.toMatchObject({ allowed: true });
  for (const section of ['access', 'departure']) {
    const body = await readInventory(section, memberId);
    const missingMembership = expect(body.complete);
    missingMembership.toBe(false);
    const blockedSections = expect(body.unavailableSections);
    blockedSections.toContain('group_membership');
  }

  await auth.handler.handle(removal, pgDb(dbs.queue));
  const appliedMembership = expect(await auth.team(memberId, teamId));
  appliedMembership.toMatchObject({ allowed: false });
  const access = await readInventory('access', memberId);
  const sourceAccess = expect(access);
  sourceAccess.toMatchObject({ complete: true, unavailableSections: [], rows: [] });
  const departure = await readInventory('departure', memberId);
  const departureReview = expect(departure);
  departureReview.toMatchObject({ complete: true, unavailableSections: [], accessLost: [] });
}
it('keeps both inventories incomplete until the last group removal is applied', waitsForGroupRemoval);

async function waitsForSharedAssistantMembership()
{
  const memberId = 'pending-group';
  const teamId = 'assistant-only-group';
  const assistantId = 'assistant-only-helper';
  await append(`member-${memberId}`, 'member.joined', {
    memberId, role: MemberRole.Member, email: 'pending@example.test', displayName: 'Pending group',
  });
  await append(`team-${teamId}`, 'team.created', {
    teamId, name: 'Assistant only', createdBy: 'owner',
  });
  await append(`assistant-${assistantId}`, 'assistant.created', {
    assistantId, kind: AssistantKind.Team, ownerId: teamId, name: 'Shared helper',
  });
  const membership = await append(`team-${teamId}`, 'team.member_added', {
    teamId, memberId, addedBy: 'owner',
  }, false);
  await project();
  const actsFor = expect(await auth.actsFor(memberId, assistantId));
  actsFor.toMatchObject({ allowed: false });

  const pendingSelection = {
    resourceType: assistantResource, resourceId: assistantId, relation: 'acts_for',
    sources: [{ kind: GrantSource.Group, groupId: teamId }],
    eligibility: { person: 'unavailable' },
  };
  const access = await readInventory('access', memberId);
  const partialAccess = expect(access);
  partialAccess.toMatchObject({ complete: false, rows: [pendingSelection] });
  const accessGaps = expect(access.unavailableSections);
  accessGaps.toContain('group_membership');
  const departure = await readInventory('departure', memberId);
  const partialDeparture = expect(departure);
  partialDeparture.toMatchObject({ complete: false, accessLost: [pendingSelection] });
  const departureGaps = expect(departure.unavailableSections);
  departureGaps.toContain('group_membership');

  await auth.handler.handle(membership, pgDb(dbs.queue));
  const selectedAccess = await readInventory('access', memberId);
  const memberAccess = expect(selectedAccess);
  memberAccess.toMatchObject({ rows: [
    { resourceId: assistantId, eligibility: { person: 'allowed' } },
  ] });
  const accessSections = expect(selectedAccess.unavailableSections);
  accessSections.not.toContain('group_membership');
  const selectedDeparture = await readInventory('departure', memberId);
  const memberDeparture = expect(selectedDeparture);
  memberDeparture.toMatchObject({ complete: true, unavailableSections: [], accessLost: [
    { resourceId: assistantId, eligibility: { person: 'allowed' } },
  ] });
}
it('waits for shared-assistant membership even without resource grants',
  waitsForSharedAssistantMembership);

async function exactRevokedInputs()
{
  const memberId = 'exact-revoked';
  const resourceId = 'exact-server';
  const subject = grantStream(AssistantGrantResource.ToolServer, resourceId);
  const grant = { resourceType: AssistantGrantResource.ToolServer, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, grantedBy: 'owner' };
  await append(subject, 'grant.given', grant);
  const revocation = { resourceType: AssistantGrantResource.ToolServer, resourceId, granteeKind: GranteeKind.Member,
    granteeId: memberId, revokedBy: 'owner' };
  const revoked = await append(subject, 'grant.revoked', revocation, false);
  await project();
  const reads = vi.spyOn(nats.store, 'readStream');
  const pending = await memberInventory(options, memberId, performance.now() + 10_000);
  const pendingGrant = expect(pending);
  pendingGrant.toMatchObject({ complete: false, rows: [], unavailableSections: ['grants'] });
  const readCount = expect(reads.mock.calls);
  readCount.toHaveLength(1);
  const readStream = expect(reads.mock.calls[0]?.[0]);
  readStream.toBe(subject);
  for (const [readSubject] of reads.mock.calls) {
    const exactStream = expect(readSubject);
    exactStream.not.toContain('*');
  }
  reads.mockRestore();
  await auth.handler.handle(revoked, pgDb(dbs.queue));
  const applied = await memberInventory(options, memberId, performance.now() + 10_000);
  const appliedGrant = expect(applied);
  appliedGrant.toMatchObject({ complete: true, rows: [] });
}
it('reads exact indexed streams and keeps an empty revocation pending its receipt', exactRevokedInputs);

async function overlappingToolGroups()
{
  const memberId = 'overlap';
  const resourceId = 'overlap-server';
  for (const teamId of ['overlap-one', 'overlap-two']) {
    const group = { teamId, name: teamId, createdBy: 'owner' };
    const membership = { teamId, memberId, addedBy: 'owner' };
    await append(`team-${teamId}`, 'team.created', group);
    await append(`team-${teamId}`, 'team.member_added', membership);
    const grant = { resourceType: AssistantGrantResource.ToolServer, resourceId, granteeKind: GranteeKind.Team,
      granteeId: teamId, grantedBy: 'owner' };
    await append(grantStream(AssistantGrantResource.ToolServer, resourceId), 'grant.given', grant);
  }
  await project();
  const review = await memberInventory(options, memberId, performance.now() + 10_000);
  const available = expect(review.complete);
  available.toBe(true);
  const rowCount = expect(review.rows);
  rowCount.toHaveLength(1);
  const grantSources = expect(review.rows[0]?.sources);
  grantSources.toHaveLength(2);
  const conversation = { conversationId: 'unrelated', assistantId: 'unrelated',
    createdBy: 'someone-else' };
  await append('conversation-unrelated', 'conversation.created', conversation);
  const message = { conversationId: 'unrelated', authorId: 'someone-else',
    authorKind: PrincipalKind.Human, utterance: 'Unrelated message content', contentType: MessageContentType.Text };
  await append('conversation-unrelated', 'message.posted', message);
  const currentReview = expect(await review.checkCurrent(performance.now() + 10_000));
  currentReview.toBe(true);
  await project();
  const after = await memberInventory(options, memberId, performance.now() + 10_000);
  const afterComplete = expect(after.complete);
  afterComplete.toBe(true);
  const currentRevision = expect(after.reviewRevision);
  currentRevision.toBe(review.reviewRevision);
  const replayLogger = createLogger('inventory-replay');
  const replayOptions = { verify: true };
  await rebuildMemberProjection(pgDb(dbs.queue), nats.reader, replayLogger, replayOptions);
  const replayed = await memberInventory(options, memberId, performance.now() + 10_000);
  const replayRevision = expect(replayed.reviewRevision);
  replayRevision.toBe(review.reviewRevision);
  const replayedRows = expect(replayed.rows);
  replayedRows.toEqual(review.rows);
}
it('counts overlapping tool groups once and ignores unrelated pending and projected chat activity',
  overlappingToolGroups);

async function blocksExpandedPeople()
{
  const memberId = 'large-audience';
  const teamId = 'large-audience-group';
  const teamIds = [teamId, 'large-audience-overlap'];
  for (const groupId of teamIds) {
    const group = { teamId: groupId, name: groupId, createdBy: 'owner' };
    const membership = { teamId: groupId, memberId, addedBy: 'owner' };
    await append(`team-${groupId}`, 'team.created', group);
    await append(`team-${groupId}`, 'team.member_added', membership);
  }
  const audience: EventEnvelope[] = [];
  for (let index = 1; index < 500; index++) {
    const data = { teamId, memberId: `audience-${index}`, addedBy: 'owner' };
    const record = { ...event(`inventory-${++counter}`, `team-${teamId}`, 'team.member_added'),
      silo: 'acme', data };
    audience.push(record);
  }
  await nats.seed(audience);
  await project();
  const atLimit = await memberInventory(options, memberId, performance.now() + 10_000);
  const atCapacity = expect(atLimit.complete);
  atCapacity.toBe(true);
  const extra = { ...event(`inventory-${++counter}`, `team-${teamId}`, 'team.member_added'),
    silo: 'acme', data: { teamId, memberId: 'audience-501', addedBy: 'owner' } };
  const extraRecords = [extra];
  await nats.seed(extraRecords);
  await project();
  const overflow = await memberInventory(options, memberId, performance.now() + 10_000);
  const capacityExceeded = expect(overflow.complete);
  capacityExceeded.toBe(false);
  const missingSections = expect(overflow.unavailableSections);
  missingSections.toContain('inventory_limits');
  const routineAvailability = expect(overflow.routines.status);
  routineAvailability.toBe('unavailable');
  const connectionAvailability = expect(overflow.personalConnections.status);
  connectionAvailability.toBe('unavailable');
}
it('counts 500 overlapping people once and blocks completeness at 501', blocksExpandedPeople);

async function blocksTooManyGroups()
{
  const memberId = 'many-groups';
  for (let index = 0; index < 101; index++) {
    const teamId = `many-groups-${index}`;
    const group = { teamId, name: teamId, createdBy: 'owner' };
    const membership = { teamId, memberId, addedBy: 'owner' };
    await append(`team-${teamId}`, 'team.created', group);
    await append(`team-${teamId}`, 'team.member_added', membership);
  }
  await project();
  const overflow = await memberInventory(options, memberId, performance.now() + 10_000);
  const audienceExceeded = expect(overflow.complete);
  audienceExceeded.toBe(false);
  const missingAudience = expect(overflow.unavailableSections);
  missingAudience.toContain('inventory_limits');
}
it('blocks completeness at 101 groups', blocksTooManyGroups);

async function recordsSources()
{
  await append('assistant-personal', 'assistant.created', {
    assistantId: 'personal', kind: AssistantKind.Personal, ownerId: 'bob',
  });
  for (const teamId of ['sales', 'support']) {
    await append(`team-${teamId}`, 'team.created', { teamId, name: teamId, createdBy: 'bob' });
    await append(`team-${teamId}`, 'team.member_added', { teamId, memberId: 'bob', addedBy: 'owner' });
    await append(grantStream(AssistantGrantResource.Model, 'gpt-6.1-sol'), 'grant.given', {
      resourceType: AssistantGrantResource.Model, resourceId: 'gpt-6.1-sol', granteeKind: GranteeKind.Team,
      granteeId: teamId, grantedBy: 'owner',
    });
  }
  const direct = await append(grantStream(AssistantGrantResource.Model, 'gpt-6.1-sol'), 'grant.given', {
    resourceType: AssistantGrantResource.Model, resourceId: 'gpt-6.1-sol', granteeKind: GranteeKind.Member,
    granteeId: 'bob', grantedBy: 'owner',
  });
  await append(grantStream(individualTool, 'tool'), 'grant.given', {
    resourceType: individualTool, resourceId: 'tool', granteeKind: GranteeKind.Member,
    granteeId: 'bob', grantedBy: 'owner',
  });
  await project();
  const response = await request('access', 'admin');
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const reportedSources = expect(response.json());
  reportedSources.toMatchObject({ rows: [
    { resourceType: AssistantGrantResource.Model, resourceId: 'gpt-6.1-sol', sources: [
      { kind: GrantSource.Group, groupId: 'sales' }, { kind: GrantSource.Group, groupId: 'support' },
      { kind: GrantSource.Direct, eventId: direct.id }], eligibility: {
      person: 'allowed', assistants: [{ assistantId: 'personal', grant: 'denied' }] } },
    { resourceType: individualTool, eligibility: { availability: 'unavailable' } },
  ] });
  const assistantGrant = await append(grantStream(AssistantGrantResource.Model, 'gpt-6.1-sol'), 'grant.given', {
    resourceType: AssistantGrantResource.Model, resourceId: 'gpt-6.1-sol', granteeKind: GranteeKind.Assistant,
    granteeId: 'personal', grantedBy: 'owner',
  }, false);
  const pendingResponse = await request('access');
  const pendingAccess = expect(pendingResponse.json());
  pendingAccess.toMatchObject({ complete: false, rows: [
    { eligibility: { assistants: [{ assistantId: 'personal', grant: 'unavailable' }] } }, {}] });
  await auth.handler.handle(assistantGrant, pgDb(dbs.queue));
  const appliedResponse = await request('access');
  const appliedAccess = expect(appliedResponse.json());
  appliedAccess.toMatchObject({ rows: [
    { eligibility: { assistants: [{ assistantId: 'personal', grant: 'allowed' }] } }, {}] });
  await project();
  const permission = vi.spyOn(auth, 'use');
  permission.mockResolvedValueOnce(unavailablePermission);
  const unavailableResponse = await request('departure');
  const departureAtFailure = expect(unavailableResponse.json());
  departureAtFailure.toMatchObject({ complete: false });
  permission.mockRestore();
}
it('records direct and multiple group reasons and checks assistant grants separately', recordsSources);

async function retainsOnlyCounts()
{
  const beforeResponse = await request('departure');
  const before = beforeResponse.json<{ reviewRevision: string }>();
  await append('assistant-shared', 'assistant.created', {
    assistantId: 'shared', kind: AssistantKind.Team, ownerId: 'sales', name: 'Shared helper',
  });
  await append('conversation-private', 'conversation.created', {
    conversationId: 'private', assistantId: 'personal', createdBy: 'bob',
  });
  await append('conversation-private', 'message.posted', {
    conversationId: 'private', authorId: 'bob', authorKind: PrincipalKind.Human,
    utterance: 'PRIVATE CONTENT',
    contentType: MessageContentType.Text,
  });
  await project();
  const spy = vi.spyOn(nats.store, 'readStream');
  const response = await request('departure');
  const responseStatus = expect(response.statusCode);
  responseStatus.toBe(200);
  const history = expect(response.json());
  history.toMatchObject({ complete: true, ownedSharedWork: [],
    retainedHistory: { count: 1 } });
  const revision = expect(response.json<{ reviewRevision: string }>().reviewRevision);
  revision.not.toBe(before.reviewRevision);
  const privateContent = expect(response.body);
  privateContent.not.toMatch(/PRIVATE CONTENT|"private"|ciphertext|keyId|secretRef|tokenId/iu);
  for (const [subject] of spy.mock.calls) {
    const readSubject = expect(subject);
    readSubject.not.toMatch(/conversation|participation/iu);
  }
  spy.mockRestore();
}
it('versions the full review and returns only private history counts and dates', retainsOnlyCounts);

async function blocksBehindProjection()
{
  await append('computer-personal', 'computer.claimed', {
    assistantId: 'personal', computerId: 'pc', generation: 1, tokenId: 'token:PRIVATE_TOKEN',
  });
  const response = await request('departure');
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const accessDetails = expect(response.json());
  accessDetails.toMatchObject({ complete: false, permissions: { remove: false } });
  const hiddenToken = expect(response.body);
  hiddenToken.not.toContain('token:PRIVATE_TOKEN');
  await project();
  const spy = vi.spyOn(nats.store, 'readStream');
  function unavailable(): never
  {
    throw new Error('SECRET FAILURE');
  }
  spy.mockImplementationOnce(unavailable);
  const unavailableStatus = expect((await request('departure')).statusCode);
  unavailableStatus.toBe(503);
  spy.mockRestore();
}
it('keeps a behind projection or failed reader distinct from an empty result', blocksBehindProjection);

const fixtureMember = 'explained';
const fixtureServer = 'explained-server';
const fixtureAssistant = 'explained-helper';
const fixtureTool = 'read';
const fixtureSubject = 'mcp-explained-server';

/** Vary the signed-in caller independently of the person whose access is being explained. */
function explanationRequest({
  sub = fixtureMember, requesterId = fixtureMember, serverId = fixtureServer,
  assistantId = fixtureAssistant, origin, toolName = fixtureTool,
}: ExplanationRequest = {})
{
  const session = { sub, orgId: 'org-acme', roles: ['owner'],
    authTime: 1790856000, exp: 2000000000 };
  const headers: Record<string, string> = {
    cookie: `${config.cookieName}=${encodeSession(config, session)}`,
  };
  if (origin) {
    headers['origin'] = origin;
  }
  const query = new URLSearchParams({ requesterId, assistantId, toolName });
  const url = `/api/org/integrations/${serverId}/access/explanation?${query}`;
  const request = { method: 'GET' as const, url, headers };
  return app.inject(request);
}

async function explainsToolSources()
{
  for (const memberId of ['explained', 'tool-outsider']) {
    const member = {
      memberId, role: MemberRole.Member, email: `${memberId}@example.test`, displayName: memberId,
    };
    await append(`member-${memberId}`, 'member.joined', member);
  }
  const group = {
    teamId: 'explained', name: 'Tool readers', createdBy: 'owner',
  };
  await append('team-explained', 'team.created', group);
  const membership = {
    teamId: 'explained', memberId: 'explained', addedBy: 'owner',
  };
  await append('team-explained', 'team.member_added', membership);
  const assistant = {
    assistantId: 'explained-helper', kind: AssistantKind.Personal, ownerId: 'explained',
  };
  await append('assistant-explained-helper', 'assistant.created', assistant);
  for (const [granteeKind, granteeId] of [
    ['member', 'explained'], ['team', 'explained'], ['assistant', 'explained-helper'],
  ]) {
    const grant = {
      resourceType: AssistantGrantResource.ToolServer, resourceId: 'explained-server',
      granteeKind, granteeId, grantedBy: 'owner',
    };
    await append(grantStream(AssistantGrantResource.ToolServer, 'explained-server'), 'grant.given', grant);
  }
  const registration = {
    serverId: 'explained-server', kind: ToolServerSource.Remote, locator: 'https://example.test/mcp',
    registeredBy: 'owner',
  };
  await append('mcp-explained-server', 'mcp.server_registered', registration);
  const catalogue = {
    serverId: 'explained-server', connectionId: 'explained-connection', accountMode: ToolAccountMode.Personal,
    toolCount: 1, schemaDigest: 'a'.repeat(64), tools: [{
      name: 'read', revision: 'a'.repeat(64), reviewed: false, costCents: 0,
    }],
  };
  await append('mcp-explained-server', 'mcp.server_discovered', catalogue);
  await project();
  const before = await nats.store.head();
  const reads = vi.spyOn(nats.store, 'readStream');
  const response = await explanationRequest();
  const responseStatus = expect(response.statusCode);
  responseStatus.toBe(200);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const toolSources = expect(response.json());
  toolSources.toMatchObject({
    person: 'allowed', assistant: 'allowed', actsFor: 'allowed',
    profile: 'absent_on_version', mode: ToolMode.Block, publication: 'unavailable',
    complete: false, sources: [
      { kind: GrantSource.Direct, granteeKind: GranteeKind.Member },
      { kind: GrantSource.Group, groupName: 'Tool readers' },
      { kind: GrantSource.Assistant, granteeKind: GranteeKind.Assistant },
    ],
  });
  const explanation = response.json<{ reasons: string[] }>();
  const profileReason = expect(explanation.reasons);
  profileReason.toContain('profile_not_available_yet');
  const publicationReason = expect(explanation.reasons);
  publicationReason.toContain('publication_unavailable');
  for (const [subject] of reads.mock.calls) {
    const exactStream = expect(subject);
    exactStream.not.toContain('*');
  }
  const unchangedPosition = expect(await nats.store.head());
  unchangedPosition.toBe(before);
  const inventory = await request('access', 'owner', 'org-acme', 'explained');
  const memberAccess = expect(inventory.json());
  memberAccess.toMatchObject({ complete: false, rows: [{ eligibility: {
    toolExplanations: [{ assistantId: 'explained-helper', toolName: 'read',
      person: 'allowed', assistant: 'allowed', profile: 'absent_on_version' }],
  } }] });
}
it('explains direct, group and assistant grants using exact inventory facts', explainsToolSources);

type ExplanationResponse = Awaited<ReturnType<typeof explanationRequest>>;

/** Check every public field, then disregard only the time of the individual access check. */
function comparableExplanation(response: ExplanationResponse)
{
  const explanation = toolAccessExplanationSchema.parse(response.json());
  const { checkedAt, ...fields } = explanation;
  return fields;
}

async function keepsExplanationPrivate()
{
  const foreignMember = { ...event('foreign-member', 'member-foreign', 'member.joined'),
    silo: 'elsewhere', data: { memberId: 'foreign', role: MemberRole.Member,
      email: 'private@example.test', displayName: 'Private name' } };
  const foreignServer = { ...event('foreign-server', 'mcp-foreign', 'mcp.server_registered'),
    silo: 'elsewhere', data: { serverId: 'foreign', kind: ToolServerSource.Remote,
      locator: 'https://private.example.test/mcp', registeredBy: 'foreign' } };
  await nats.seed([foreignMember, foreignServer]);
  await project();
  const own = await explanationRequest();
  const admin = await explanationRequest({ sub: 'owner' });
  const adminStatus = expect(admin.statusCode);
  adminStatus.toBe(200);
  const ownBody = comparableExplanation(own);
  const adminBody = comparableExplanation(admin);
  const sameExplanation = expect(adminBody);
  sameExplanation.toEqual(ownBody);
  const redactedReply = expect(admin.body);
  redactedReply.not.toMatch(/example\.test|ciphertext|secretRef|displayName/u);
  const outsider = expect((await explanationRequest({ sub: 'tool-outsider' })).statusCode);
  outsider.toBe(403);
  const wrongRequester = expect((await explanationRequest({ requesterId: 'bob' })).statusCode);
  wrongRequester.toBe(403);
  const foreignRequester = expect((await explanationRequest({ sub: 'owner', requesterId: 'foreign' })).statusCode);
  foreignRequester.toBe(403);
  const foreignServerStatus = expect((await explanationRequest({ sub: 'owner', serverId: 'foreign' })).statusCode);
  foreignServerStatus.toBe(403);
  const wrongAssistant = expect((await explanationRequest({ sub: 'owner', assistantId: 'personal' })).statusCode);
  wrongAssistant.toBe(403);
  const foreignOrigin = expect((await explanationRequest({ origin: 'https://foreign.test' })).statusCode);
  foreignOrigin.toBe(403);
}
it('allows only own or admin explanations and returns the same safe detail', keepsExplanationPrivate);

async function distinguishesToolIamFailure()
{
  const use = vi.spyOn(auth, 'use');
  use.mockResolvedValue(unavailablePermission);
  const response = await explanationRequest({ sub: 'owner' });
  const responseStatus = expect(response.statusCode);
  responseStatus.toBe(200);
  const explanation = expect(response.json());
  explanation.toMatchObject({ person: 'unavailable', assistant: 'unavailable',
    profile: 'absent_on_version', availability: 'unavailable', complete: false,
  });
  const body = response.json<{ reasons: string[] }>();
  const failureReasons = expect(body.reasons);
  failureReasons.toContain('iam_unavailable');
  const hiddenFields = expect(response.body);
  hiddenFields.not.toContain('missing_requester_grant');
}
it('keeps absent profile evidence separate from an IAM outage', distinguishesToolIamFailure);

async function permitsSlowExplanation()
{
  const original = nats.store.readStream.bind(nats.store);
  function finishDelay(resolve: () => void)
  {
    setTimeout(resolve, 2100);
  }
  async function* delayed(subject: string, from = 1, deadline = Infinity)
  {
    if (subject === fixtureSubject) {
      await new Promise<void>(finishDelay);
    }
    yield* original(subject, from, deadline);
  }
  const querySpy = vi.spyOn(nats.store, 'readStream');
  querySpy.mockImplementation(delayed);
  const started = performance.now();
  const response = await explanationRequest();
  const elapsed = expect(performance.now() - started);
  elapsed.toBeGreaterThan(2000);
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const responseFields = expect(response.json());
  responseFields.toMatchObject({ person: 'allowed', assistant: 'allowed' });
}
it('lets a read finish after two seconds without treating it as lost access', permitsSlowExplanation);

async function explainsMissingAssistantGrant()
{
  const assistant = {
    assistantId: 'ungranted-helper', kind: AssistantKind.Personal, ownerId: 'explained',
  };
  await append('assistant-ungranted-helper', 'assistant.created', assistant);
  await project();
  const response = await explanationRequest({ assistantId: 'ungranted-helper' });
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const explanation = expect(response.json());
  explanation.toMatchObject({ person: 'allowed', assistant: 'denied',
    actsFor: 'allowed' });
  const body = response.json<{ reasons: string[] }>();
  const unavailableReasons = expect(body.reasons);
  unavailableReasons.toContain('missing_assistant_grant');
}
it('keeps the assistant grant separate from the requester grant', explainsMissingAssistantGrant);

const privatePolicyFields = [
  'mode', 'review', 'profile', 'freshness', 'policySequence', 'policyRevision',
  'catalogueCheckedAt', 'catalogueExpiresAt', 'reviewRevision',
];

function expectNoPolicy(response: ExplanationResponse)
{
  // Preserve unexpected keys so the assertions can detect a policy leak on any response.
  const body = messageJsonSchema.parse(response.json());
  for (const field of privatePolicyFields) {
    const omittedField = expect(body);
    omittedField.not.toHaveProperty(field);
  }
  const hiddenTool = expect(response.body);
  hiddenTool.not.toContain('tool_not_found');
}

async function refusesServerProbes()
{
  const memberId = 'probe-member';
  const assistantId = 'probe-helper';
  const member = { memberId, role: MemberRole.Member, email: 'probe@example.test',
    displayName: 'Probe member' };
  const assistant = { assistantId, kind: AssistantKind.Personal, ownerId: memberId };
  await append(`member-${memberId}`, 'member.joined', member);
  await append(`assistant-${assistantId}`, 'assistant.created', assistant);
  await project();
  const reads = vi.spyOn(nats.store, 'readStream');
  for (const [serverId, toolName] of [
    ['explained-server', 'read'], ['unknown-server', 'read'],
    ['explained-server', 'unknown-tool'],
  ] as const) {
    const response = await explanationRequest({ sub: memberId, requesterId: memberId, serverId, assistantId, toolName });
    const statusCode = expect(response.statusCode);
    statusCode.toBe(403);
    const refused = expect(response.json());
    refused.toEqual({ status: MemberReply.Refused });
    const cachePolicy = expect(response.headers['cache-control']);
    cachePolicy.toBe('no-store');
    expectNoPolicy(response);
  }
  for (const [subject] of reads.mock.calls) {
    const streamName = expect(subject);
    streamName.not.toMatch(/^mcp-/u);
  }
}
it('refuses guessed servers and tools identically before reading private policy', refusesServerProbes);

async function refusesUnknownTools()
{
  const policyPosition = await nats.store.head('mcp-explained-server');
  for (const viewer of ['explained', 'owner', 'admin']) {
    const allowed = await explanationRequest({ sub: viewer });
    const allowedStatus = expect(allowed.statusCode);
    allowedStatus.toBe(200);
    const allowedTools = expect(allowed.json());
    allowedTools.toMatchObject({ person: 'allowed', assistant: 'allowed',
      mode: ToolMode.Block, policySequence: policyPosition, policyRevision: policyPosition });
    const missingTool = await explanationRequest({ sub: viewer, toolName: 'unknown-tool' });
    const unknownStatus = expect(missingTool.statusCode);
    unknownStatus.toBe(403);
    const refusal = expect(missingTool.json());
    refusal.toEqual({ status: MemberReply.Refused });
    expectNoPolicy(missingTool);
  }
}
it('keeps allowed member and admin detail while refusing unknown tools', refusesUnknownTools);

async function hidesMissingGrantPolicy()
{
  const response = await explanationRequest({ assistantId: 'ungranted-helper' });
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const explanation = expect(response.json());
  explanation.toMatchObject({ person: 'allowed', assistant: 'denied',
    reasons: ['missing_assistant_grant'] });
  expectNoPolicy(response);
  const admin = await explanationRequest({ sub: 'admin', requesterId: 'probe-member', assistantId: 'probe-helper' });
  const adminStatus = expect(admin.statusCode);
  adminStatus.toBe(200);
  const adminExplanation = expect(admin.json());
  adminExplanation.toMatchObject({ person: 'denied', assistant: 'denied' });
  expectNoPolicy(admin);
}
it('returns only permission reasons for a permitted missing-grant explanation', hidesMissingGrantPolicy);

async function refusesUnavailableVisibility()
{
  const use = vi.spyOn(auth, 'use');
  use.mockResolvedValue(unavailablePermission);
  const member = await explanationRequest();
  const memberStatus = expect(member.statusCode);
  memberStatus.toBe(503);
  const memberReply = expect(member.json());
  memberReply.toEqual({ status: MemberReply.Unavailable });
  expectNoPolicy(member);
  const noRow = await explanationRequest({ sub: 'owner', requesterId: 'probe-member', assistantId: 'probe-helper' });
  const missingStatus = expect(noRow.statusCode);
  missingStatus.toBe(503);
  const missingReply = expect(noRow.json());
  missingReply.toEqual({ status: MemberReply.Unavailable });
  expectNoPolicy(noRow);
}
it('returns unavailable when server visibility or an absent-row grant check fails',
  refusesUnavailableVisibility);

async function waitsForNewGrantInputs()
{
  const memberId = 'late-grantee';
  const assistantId = 'late-helper';
  const serverId = 'late-server';
  const member = { memberId, role: MemberRole.Member, email: 'late@example.test',
    displayName: 'Late grantee' };
  const assistant = { assistantId, kind: AssistantKind.Personal, ownerId: memberId };
  await append(`member-${memberId}`, 'member.joined', member);
  await append(`assistant-${assistantId}`, 'assistant.created', assistant);
  await project();
  for (const [granteeKind, granteeId] of [['member', memberId], ['assistant', assistantId]]) {
    const grant = { resourceType: AssistantGrantResource.ToolServer, resourceId: serverId,
      granteeKind, granteeId, grantedBy: 'owner' };
    await append(grantStream(AssistantGrantResource.ToolServer, serverId), 'grant.given', grant);
  }
  const registration = { serverId, kind: ToolServerSource.Remote, locator: 'https://example.test/mcp',
    registeredBy: 'owner' };
  await append(`mcp-${serverId}`, 'mcp.server_registered', registration);
  const catalogue = { serverId, connectionId: 'late-connection', accountMode: ToolAccountMode.None,
    toolCount: 1, schemaDigest: 'c'.repeat(64), tools: [{
      name: 'read', revision: 'c'.repeat(64), reviewed: false, costCents: 0,
    }] };
  await append(`mcp-${serverId}`, 'mcp.server_discovered', catalogue);
  try {
    const memberGrant = expect(await auth.use('person', memberId, 'mcp_server', serverId));
    memberGrant
      .toMatchObject({ allowed: true });
    const assistantGrant = expect(await auth.use('assistant', assistantId, 'mcp_server', serverId));
    assistantGrant
      .toMatchObject({ allowed: true });
    const inventory = await memberInventory(options, memberId, performance.now() + 10_000);
    const pendingSections = expect(inventory.unavailableSections);
    pendingSections.toContain('inventory_index');
    const pendingRows = expect(inventory.rows);
    pendingRows.toEqual([]);
    for (const outage of [false, true]) {
      const use = vi.spyOn(auth, 'use');
      if (outage) {
        use.mockResolvedValue(unavailablePermission);
      }
      const response = await explanationRequest({ sub: 'owner', requesterId: memberId, serverId, assistantId });
      const pendingStatus = expect(response.statusCode);
      pendingStatus.toBe(503);
      const pendingExplanation = expect(response.json());
      pendingExplanation.toEqual({ status: MemberReply.Unavailable });
      const pendingContent = expect(response.body);
      pendingContent.not.toMatch(/missing_requester_grant|missing_assistant_grant/u);
      expectNoPolicy(response);
      use.mockRestore();
    }
  } finally {
    await project();
  }
  const caughtUp = await explanationRequest({ sub: memberId, requesterId: memberId, serverId, assistantId });
  const updatedStatus = expect(caughtUp.statusCode);
  updatedStatus.toBe(200);
  const updatedExplanation = expect(caughtUp.json());
  updatedExplanation.toMatchObject({ person: 'allowed', assistant: 'allowed' });
}
it('does not claim missing grants while the member projection is paused', waitsForNewGrantInputs);

async function permitsPendingChatHistory()
{
  const conversation = { conversationId: 'explanation-pending-chat',
    assistantId: 'explained-helper', createdBy: 'explained' };
  await append('conversation-explanation-pending-chat', 'conversation.created', conversation);
  try {
    const response = await explanationRequest({ assistantId: 'ungranted-helper' });
    const statusCode = expect(response.statusCode);
    statusCode.toBe(200);
    const explanation = expect(response.json());
    explanation.toMatchObject({ person: 'allowed', assistant: 'denied',
      reasons: ['missing_assistant_grant'] });
    expectNoPolicy(response);
  } finally {
    await project();
  }
}
it('does not let pending chat history refuse a missing-grant explanation', permitsPendingChatHistory);

async function reportsExplanationOverflow()
{
  type Discovered = ReturnType<typeof mcpServerDiscoveredDataSchema.parse>;
  const tools: NonNullable<Discovered['tools']> = [];
  for (let index = 0; index < 51; index++) {
    const tool = { name: `read-${index}`, revision: 'b'.repeat(64),
      reviewed: false, costCents: 0 };
    tools.push(tool);
  }
  const catalogue = {
    serverId: 'explained-server', connectionId: 'explained-connection', accountMode: ToolAccountMode.None,
    toolCount: 51, schemaDigest: 'b'.repeat(64), tools,
  };
  await append('mcp-explained-server', 'mcp.server_discovered', catalogue);
  await project();
  const response = await request('access', 'owner', 'org-acme', 'explained');
  const inventory = memberAccessSchema.parse(response.json());
  const complete = expect(inventory.complete);
  complete.toBe(false);
  const missingSections = expect(inventory.unavailableSections);
  missingSections.toContain('tool_limits');
  const overflowReport = expect(response.json());
  overflowReport.toMatchObject({ rows: [{ eligibility: {
    toolExplanationTotal: null,
  } }] });
}
it('reports a tool explanation limit without claiming an exact total', reportsExplanationOverflow);

async function blocksUnsupportedRecords()
{
  const previousResponse = await request('departure');
  const previous = previousResponse.json<{ reviewRevision: string }>();
  await append('member-bob', 'member.role_changed', {
    memberId: 'bob', previousRole: MemberRole.Member, newRole: MemberRole.Admin, changedBy: 'owner',
  });
  await project();
  const changedResponse = await request('departure');
  const changed = changedResponse.json<{ reviewRevision: string }>();
  const changedRevision = expect(changed.reviewRevision);
  changedRevision.not.toBe(previous.reviewRevision);
  await append('assistant-unsupported', 'assistant.created', {
    assistantId: 'unsupported', kind: AssistantKind.Team, ownerId: 'bob',
  });
  await append('routine-old', 'routine.created', {
    routineId: 'old', assistantId: 'shared', schedule: 'daily', createdBy: 'bob',
  });
  await append('connection-old', 'connection.created', {
    userId: 'bob', serverId: 'server', profile: 'default', secretRef: 'secret:PRIVATE_KEY',
  });
  await project();
  const response = await request('departure');
  const unsupportedReply = expect(response.json());
  unsupportedReply.toMatchObject({ complete: false, permissions: { remove: false },
    routines: { status: unsupportedHistory },
    personalConnections: { status: unsupportedHistory } });
  const body = response.json<{ unavailableSections: string[] }>();
  const missingSections = expect(body.unavailableSections);
  missingSections.toContain('unsupported_ownership');
  await append(grantStream('memory', 'PRIVATE_RESOURCE'), 'grant.given', {
    resourceType: unsupportedMemory, resourceId: 'PRIVATE_RESOURCE', granteeKind: GranteeKind.Member,
    granteeId: 'bob', grantedBy: 'owner',
  });
  await project();
  const unsupported = await readDeparture('bob');
  const unsupportedSections = expect(unsupported.unavailableSections);
  unsupportedSections.toContain('unsupported_grants');
  const removalPermission = expect(unsupported.permissions.remove);
  removalPermission.toBe(false);
  const access = await request('access');
  const privateAccess = expect(access.body);
  privateAccess.not.toContain('PRIVATE_RESOURCE');
  await append('member-admin', 'member.removed', { memberId: 'admin', removedBy: 'owner' });
  const retainedAccess = expect((await request('access', 'admin')).statusCode);
  retainedAccess.toBe(403);
  const retainedReview = expect((await request('departure', 'pending')).statusCode);
  retainedReview.toBe(403);
  const disclosedSecret = expect(response.body);
  disclosedSecret.not.toContain('secret:PRIVATE_KEY');
}
it('versions member changes and blocks unsupported ownership, routines and connections', blocksUnsupportedRecords);
