import { assert, expect, it } from 'vitest';

import {
  memberAccessSchema, memberDepartureSchema, toolAccessExplanationSchema,
} from '../src/member-inventory.ts';

// Use the words sent to a reviewer, independently of the access schema.
const reviewExample = {
  Group: 'group',
  Ask: 'ask',
  Tool: 'tool',
  Absent: 'absent_on_version',
  Unsupported: 'unsupported_history',
} as const;

const checkedAt = '2026-11-19T14:03:00Z';
const grants = { person: 'denied', assistant: 'allowed', actsFor: 'unavailable' };
const rejected = {
  serverId: 'one', requesterId: 'alex', assistantId: 'reviewer', toolName: 'read',
  checkedAt, ...grants, reasons: ['missing_grant'], complete: false, availability: 'unavailable',
};
const source = { kind: reviewExample.Group, groupId: 'finance', eventId: 'grant-1', sequence: 1 };
const review = {
  assistantId: 'reviewer', toolName: 'read', checkedAt, ...grants,
  profile: 'not_required', mode: reviewExample.Ask, review: 'current', publication: 'unavailable',
  freshness: 'current', policySequence: 1, policyRevision: 4, catalogueCheckedAt: null,
  catalogueExpiresAt: null, availability: 'unavailable', reasons: ['missing_grant'],
};
const member = {
  resourceType: reviewExample.Tool, resourceId: 'one', relation: 'use', sources: [source],
};
const eligibility = {
  person: 'denied', assistants: [], availability: 'unavailable', toolExplanationTotal: null,
};
const inventory = { checkedAt, complete: false, unavailableSections: ['tools'] };

function protectsPrivateDetails()
{
  const checkedRejected = expect(toolAccessExplanationSchema.parse(rejected));
  checkedRejected.toStrictEqual(rejected);
  const details = [
    { reviewRevision: 'v4' }, { profile: 'unavailable' }, { sources: [source] },
    { policySequence: 1 }, { complete: true }, { availability: 'available' },
  ];
  for (const extra of details) {
    const reply = toolAccessExplanationSchema.safeParse({ ...rejected, ...extra });
    assert.equal(reply.success, false);
  }

  const permitted = {
    ...review, serverId: 'one', requesterId: 'alex', sources: [source],
    reviewRevision: 'v4', complete: true, unavailableSections: [],
  };
  const checkedPermitted = expect(toolAccessExplanationSchema.parse(permitted));
  checkedPermitted.toStrictEqual(permitted);
}

function limitsExplanations()
{
  const tools: Array<typeof review> = [];
  for (let index = 0; index < 50; index++)
    tools.push(review);
  const checks = { ...eligibility, toolExplanations: tools };
  const page = { ...inventory, rows: [{ ...member, eligibility: checks }] };
  const checkedPage = expect(memberAccessSchema.parse(page));
  checkedPage.toStrictEqual(page);
  tools.push(review);
  assert.equal(memberAccessSchema.safeParse(page).success, false);
}

function checksDeparture()
{
  const available = { status: reviewExample.Absent, message: 'None recorded.' };
  const unavailable = { status: reviewExample.Unsupported, message: 'Earlier version.' };
  const departure = {
    ...inventory, memberSequence: 7, ownershipSequence: 4, reviewRevision: 'v4',
    accessLost: [{ ...member, eligibility }], ownedSharedWork: [],
    routines: unavailable, personalConnections: available, personalComputer: [],
    retainedHistory: null, permissions: { remove: false },
  };
  const checkedDeparture = expect(memberDepartureSchema.parse(departure));
  checkedDeparture.toStrictEqual(departure);
  const missing = { ...departure, ownershipSequence: undefined };
  assert.equal(memberDepartureSchema.safeParse(missing).success, false);
  const invalid = { ...departure, permissions: { remove: 'yes' } };
  assert.equal(memberDepartureSchema.safeParse(invalid).success, false);
}

it('withholds the policy and source details of a missing grant', protectsPrivateDetails);
it('allows at most fifty explanations even when their total is unavailable', limitsExplanations);
it('requires a checked position and removal permission in a departure review', checksDeparture);
