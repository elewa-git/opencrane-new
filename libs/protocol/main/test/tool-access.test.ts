import { assert, expect, it } from 'vitest';

import { integrationFactsSchema } from '../src/integrations.ts';
import {
  modelAccessCandidatesQuerySchema,
  modelAccessCommandSchema,
  modelAccessGrantSchema,
  modelAccessReceiptSchema,
} from '@opencrane/protocol-models-access';
import {
  initialReviewAudienceSchema, toolAudienceChangeSchema, toolAudienceReferenceSchema,
  toolAudienceSchema, toolAudienceStatusSchema, toolExplanationNamePattern,
} from '../src/tool-access.ts';

const timestamp = '2026-10-22T10:00:00.000Z';
const grant = {
  granteeKind: 'member', granteeId: 'alex', displayName: 'Alex', source: 'direct',
  state: 'granted', eventId: 'grant-alex', eventTime: timestamp, sequence: 4,
  projection: 'current', iam: 'current', membershipStatus: null,
};
const projection = { content: 'current', iam: 'current', sequence: 5 };
const current = {
  serverId: 'fixture', expectedSequence: 5, loadedAt: timestamp, canManage: true,
  grants: [grant], complete: true, grantTotal: 1, projection,
};

function reviewRules() {
  const waiting = { ...current, projection: { ...projection, content: 'applying' } };
  expect(initialReviewAudienceSchema.safeParse(waiting).success).toBe(false);
  expect(toolAudienceSchema.safeParse(waiting).success).toBe(true);
  const newStatus = { ...current, grants: [{ ...grant, membershipStatus: 'unconfirmed' }] };
  expect(initialReviewAudienceSchema.safeParse(newStatus).success).toBe(false);
  expect(toolAudienceSchema.safeParse(newStatus).success).toBe(true);
  const grants = Array.from<typeof grant>({ length: 100 }).fill(grant);
  expect(toolAudienceSchema.safeParse({ ...current, grants }).success).toBe(true);
  grants.push(grant);
  expect(toolAudienceSchema.safeParse({ ...current, grants }).success).toBe(false);
  expect(initialReviewAudienceSchema.safeParse({ ...current, grants }).success).toBe(true);
}

function originalCommand() {
  const commandId = 'original-command';
  const pending = { commandId, action: 'grant' };
  expect(toolAudienceReferenceSchema.parse(pending)).toEqual(pending);
  expect(toolAudienceReferenceSchema.safeParse({ ...pending, serverId: 'fixture' }).success)
    .toBe(false);
  const receipt = {
    status: 'appended', serverId: 'fixture', commandId, operation: 'grant.given',
    sequence: 5, currentSequence: 5, changeId: 'change-one',
    projection: { content: 'current', iam: 'current' },
  };
  expect(toolAudienceChangeSchema.parse(receipt)).toEqual(receipt);
  expect(toolAudienceChangeSchema.safeParse({ ...receipt, modelId: 'other' }).success).toBe(false);
  expect(toolAudienceStatusSchema.parse({ status: 'no_effect', reason: 'existing' }))
    .toEqual({ status: 'no_effect' });
}

function toolNames() {
  expect(toolExplanationNamePattern.test('a_z-X.0')).toBe(true);
  expect(toolExplanationNamePattern.test('a'.repeat(100))).toBe(true);
  expect(toolExplanationNamePattern.test('a'.repeat(101))).toBe(false);
  expect(toolExplanationNamePattern.test('bad tool')).toBe(false);
  expect(toolExplanationNamePattern.test('')).toBe(false);
}

it('keeps the first publication checks separate from audience editing', reviewRules);
it('checks the saved permission reference and its server receipt', originalCommand);
it('limits explanation links to recognised tool names', toolNames);

/** Preserve the recipient names used by the model editor and the saved tool audience. */
function checkRecipientChoices()
{
  const recipients = ['member', 'team', 'assistant'];
  const names = { member: 'member', team: 'team', assistant: 'assistant' };
  const allowedFor = integrationFactsSchema.shape.allowedFor;
  const grant = allowedFor.shape.grants.element;
  assert.deepEqual(grant.shape.granteeKind.options, recipients);
  assert.deepEqual(modelAccessCandidatesQuerySchema.shape.kind.options, recipients);
  assert.deepEqual(modelAccessCommandSchema.shape.granteeKind.options, recipients);
  assert.deepEqual(modelAccessGrantSchema.shape.granteeKind.enum, names);
}

it('keeps the recipient choices stable for models and tools', checkRecipientChoices);

/** Preserve the recorded grant operations and the resulting states shown in Web. */
function checkGrantChanges()
{
  const operations = ['grant.given', 'grant.revoked'];
  const states = ['granted', 'revoked'];
  const names = { granted: 'granted', revoked: 'revoked' };
  const allowedFor = integrationFactsSchema.shape.allowedFor;
  const grant = allowedFor.shape.grants.element;
  assert.deepEqual(modelAccessReceiptSchema.shape.operation.options, operations);
  assert.deepEqual(grant.shape.state.options, states);
  assert.deepEqual(modelAccessGrantSchema.shape.state.enum, names);
}

it('distinguishes recorded operations from displayed grant states', checkGrantChanges);
