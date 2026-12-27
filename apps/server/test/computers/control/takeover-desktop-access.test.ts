import { PassThrough } from 'node:stream';
import { expect, it } from 'vitest';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { objectId, TupleClient } from '@opencrane/authz/client';
import { controlDesktopAccess } from '@opencrane/computers-control/access';
import { viewFixture } from '../../support/viewing/view-fixture.ts';

/** Keep the grant examples independent of the production permission checks. */
const granteeExamples = { Team: 'team', Assistant: 'assistant' } as const;
type Grantee = typeof granteeExamples[keyof typeof granteeExamples];

const permissionExamples = {
  Read: 'chat read',
  Use: 'desktop use',
  Receipt: 'grant receipt',
} as const;
type Permission = typeof permissionExamples[keyof typeof permissionExamples];

const accessExamples = { Desktop: 'shared_desktop', Applied: 'ok' } as const;

type Fixture = Awaited<ReturnType<typeof viewFixture>>;

function open()
{
  return Promise.resolve(new PassThrough());
}

async function createTeam({ append }: Fixture, groupId: string, applied = true)
{
  const subject = `team-${groupId}`;
  await append(subject, 'team.created', { teamId: groupId, name: groupId, createdBy: 'alice' },
    applied);
  await append(subject, 'team.member_added', {
    teamId: groupId, memberId: 'alice', addedBy: 'alice',
  }, applied);
}

async function giveDesktop({ append }: Fixture, granteeId: string,
  granteeKind: Grantee = granteeExamples.Team)
{
  const resourceType = accessExamples.Desktop;
  const resourceId = 'desktop';
  const subject = grantStream(resourceType, resourceId);
  return append(subject, 'grant.given', {
    resourceType, resourceId, granteeId, granteeKind, grantedBy: 'alice',
  }, true);
}

function access(fixture: Fixture)
{
  const options = { ...fixture, silo: 'test', store: fixture.nats.store };
  return controlDesktopAccess(options, 'alice', 'chat', 'desktop');
}

async function unconfirmedTeamDoesNotMaskAnotherTeam()
{
  const fixture = await viewFixture(open);
  const auth = memberAuthorisation(fixture.binding);
  try {
    await createTeam(fixture, 'applying', false);
    await giveDesktop(fixture, 'applying');
    await createTeam(fixture, 'current');
    const valid = await giveDesktop(fixture, 'current');
    const allowed = await access(fixture);
    const currentTeamReceipts = expect(allowed.receipts);
    currentTeamReceipts.toEqual([valid.id]);
    const canControl = expect(
      (await auth.controlDesktop('alice', 'chat', 'desktop', allowed.receipts)).allowed
    );
    canControl
      .toBe(true);

    const { append } = fixture;
    await append('team-applying', 'team.member_removed', {
      teamId: 'applying', memberId: 'alice', removedBy: 'bob',
    });
    await append('team-current', 'team.member_removed', {
      teamId: 'current', memberId: 'alice', removedBy: 'bob',
    });
    const changedMembership = expect(allowed.fresh()).rejects;
    await changedMembership.toThrow('Paying group authority changed');
    // Keep the old OpenFGA tuple to prove that the saved removal decides access.
    const remainingTuple = expect((await auth.team('alice', 'current')).allowed);
    remainingTuple.toBe(true);
    const revokedAccess = expect(access(fixture)).rejects;
    await revokedAccess.toThrow(/^Desktop access required$/u);
  } finally {
    await fixture.close();
  }
}
it('lets one current team grant control and refuses stale saved team access',
  unconfirmedTeamDoesNotMaskAnotherTeam, 30_000);

async function sameNamedAssistantCannotGrantMemberAccess()
{
  const fixture = await viewFixture(open);
  try {
    await createTeam(fixture, 'alice');
    await giveDesktop(fixture, 'alice', granteeExamples.Assistant);
    const assistantGrant = expect(access(fixture)).rejects;
    await assistantGrant.toThrow('Desktop access required');
  } finally {
    await fixture.close();
  }
}
it('keeps assistant grants apart from team and individual desktop grants',
  sameNamedAssistantCannotGrantMemberAccess, 30_000);

async function withholdPermission(fixture: Fixture, permission: Permission, eventId: string)
{
  const client = new TupleClient(fixture.binding);
  if (permission === permissionExamples.Receipt) {
    const receipt = { user: objectId('silo', 'test'), relation: 'applied',
      object: objectId('projection_event', 'test', eventId) };
    await client.write([], [receipt]);
  } else if (permission === permissionExamples.Use) {
    const resource = objectId('resource', 'test', 'shared_desktop', 'desktop');
    const team = objectId('team', 'test', 'current');
    await client.write([], [{ user: `${team}#member`, relation: 'use', object: resource }]);
  } else {
    const conversation = objectId('conversation', 'test', 'chat');
    const alice = objectId('person', 'test', 'alice');
    await client.write([], [{ user: alice, relation: 'participant', object: conversation }]);
  }
}

async function checksOneOpenFgaControlCondition(permission: Permission)
{
  const fixture = await viewFixture(open);
  const auth = memberAuthorisation(fixture.binding);
  try {
    await createTeam(fixture, 'current');
    const grant = await giveDesktop(fixture, 'current');
    const { receipts } = await access(fixture);
    const teamReceipts = expect(receipts);
    teamReceipts.toEqual([grant.id]);
    const controlBeforeRemoval = expect(
      (await auth.controlDesktop('alice', 'chat', 'desktop', receipts)).allowed
    );
    controlBeforeRemoval.toBe(true);
    await withholdPermission(fixture, permission, grant.id);
    const canRead = expect((await auth.conversation('alice', 'chat', 'read')).allowed);
    canRead
      .toBe(permission !== permissionExamples.Read);
    const canUse = expect((await auth.use('person', 'alice', 'shared_desktop', 'desktop')).allowed);
    canUse
      .toBe(permission !== permissionExamples.Use);
    const applied = expect(await auth.applied(grant.id));
    applied.toBe(permission !== permissionExamples.Receipt);
    const denied = await auth.controlDesktop('alice', 'chat', 'desktop', receipts);
    const accessAfterRemoval = expect(denied);
    accessAfterRemoval.toMatchObject({ status: accessExamples.Applied, allowed: false });
  } finally {
    await fixture.close();
  }
}
const withheldPermissions = Object.values(permissionExamples);
it.each(withheldPermissions)(
  'requires the OpenFGA %s independently for a team-only control grant',
  checksOneOpenFgaControlCondition, 30_000,
);

/** A current team grant cannot restore silo membership after a saved removal. */
async function refusesRemovedMemberWithCurrentTeam()
{
  const fixture = await viewFixture(open);
  try {
    await createTeam(fixture, 'operators');
    await giveDesktop(fixture, 'operators');
    const auth = memberAuthorisation(fixture.binding);
    const removal = { memberId: 'alice', removedBy: 'owner' };
    await fixture.append('member-alice', 'member.removed', removal);
    const applied = await auth.team('alice', 'operators');
    const teamStillGranted = expect(applied.allowed);
    teamStillGranted.toBe(true);
    const denied = expect(access(fixture)).rejects;
    await denied.toThrow(/^Active silo membership required$/u);
  } finally {
    await fixture.close();
  }
}

it('refuses a removed member even when the desktop team grant is still applied',
  refusesRemovedMemberWithCurrentTeam, 30_000);
