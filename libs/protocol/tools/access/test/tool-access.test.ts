/** @file Keep the editor's pending grants distinct from current first publication results. */
import { assert, it } from 'vitest';

import {
  initialReviewAudienceSchema,
  toolAudienceChangeSchema,
  toolAudienceReferenceSchema,
  toolAudienceSchema,
  toolAudienceStatusSchema,
  toolExplanationNamePattern,
} from '../src/tool-access.ts';

// Keep the expected wire values independent of the schemas that read the replies.
const wire = {
  person: 'member',
  active: 'granted',
  unrecognised: 'unconfirmed',
  give: 'grant',
  saved: 'appended',
  permissionAdded: 'grant.given',
  unchanged: 'no_effect',
  alreadySet: 'existing',
} as const;
const timestamp = '2026-10-22T10:00:00.000Z';
const progress = { current: 'current', pending: 'applying' } as const;
const membershipStates = ['joined', 'invited', 'departed', 'unknown'] as const;
const grant = {
  granteeKind: wire.person, granteeId: 'alex', displayName: 'Alex', source: 'direct',
  state: wire.active, eventId: 'grant-alex', eventTime: timestamp, sequence: 4,
  projection: progress.current, iam: progress.current, membershipStatus: null,
};
const projection = { content: progress.current, iam: progress.current, sequence: 5 };
const current = {
  serverId: 'fixture', expectedSequence: 5, loadedAt: timestamp, canManage: true,
  grants: [grant], complete: true, grantTotal: 1, projection,
};

function reviewRules()
{
  const waiting = { ...current, projection: { ...projection, content: progress.pending } };
  assert.isFalse(initialReviewAudienceSchema.safeParse(waiting).success);
  assert.isTrue(toolAudienceSchema.safeParse(waiting).success);

  const pending = { ...current, grants: [{ ...grant, iam: progress.pending }] };
  assert.isFalse(initialReviewAudienceSchema.safeParse(pending).success);
  assert.isTrue(toolAudienceSchema.safeParse(pending).success);

  const newStatus = { ...current, grants: [{ ...grant, membershipStatus: wire.unrecognised }] };
  assert.isFalse(initialReviewAudienceSchema.safeParse(newStatus).success);
  assert.isTrue(toolAudienceSchema.safeParse(newStatus).success);
}

function memberships()
{
  const grants = initialReviewAudienceSchema.shape.grants.element;
  const membership = grants.shape.membershipStatus;
  const states = membership.unwrap();
  assert.deepEqual(states.options, [...membershipStates]);
  assert.isNull(membership.parse(null));
  const editor = toolAudienceSchema.shape.projection;
  const updates = [progress.current, progress.pending];
  assert.deepEqual(editor.shape.content.options, updates);
  assert.deepEqual(editor.shape.iam.options, updates);
}

function grantLimit()
{
  const grants = Array.from<typeof grant>({ length: 100 });
  grants.fill(grant);
  const fullPage = { ...current, grants };
  assert.isTrue(toolAudienceSchema.safeParse(fullPage).success);

  const overLimit = { ...current, grants: [...grants, grant] };
  assert.isFalse(toolAudienceSchema.safeParse(overLimit).success);
  assert.isTrue(initialReviewAudienceSchema.safeParse(overLimit).success);
}

function originalCommand()
{
  const commandId = 'original-command';
  const pending = { commandId, action: wire.give };
  assert.deepEqual(toolAudienceReferenceSchema.parse(pending), pending);
  const extraField = { ...pending, serverId: 'fixture' };
  assert.isFalse(toolAudienceReferenceSchema.safeParse(extraField).success);

  const receipt = {
    status: wire.saved, serverId: 'fixture', commandId, operation: wire.permissionAdded,
    sequence: 5, currentSequence: 5, changeId: 'change-one',
    projection: { content: progress.current, iam: progress.current },
  } as const;
  assert.deepEqual(toolAudienceChangeSchema.parse(receipt), receipt);
  const wrongTarget = { ...receipt, modelId: 'other' };
  assert.isFalse(toolAudienceChangeSchema.safeParse(wrongTarget).success);
  const noChange = { status: wire.unchanged, reason: wire.alreadySet };
  const expected = { status: wire.unchanged };
  assert.deepEqual(toolAudienceStatusSchema.parse(noChange), expected);
}

function toolNames()
{
  assert.isTrue(toolExplanationNamePattern.test('a_z-X.0'));
  assert.isTrue(toolExplanationNamePattern.test('a'.repeat(100)));
  assert.isFalse(toolExplanationNamePattern.test('a'.repeat(101)));
  assert.isFalse(toolExplanationNamePattern.test('bad tool'));
  assert.isFalse(toolExplanationNamePattern.test(''));
}

it('keeps the first publication checks separate from audience editing', reviewRules);
it('recognises membership states and progress reported by the server', memberships);
it('limits the editor to one page and checks the full list for publication', grantLimit);
it('checks the saved permission reference and its server receipt', originalCommand);
it('limits explanation links to recognised tool names', toolNames);
