import { assert, expect, it } from 'vitest';
import {
  sessionAssistantListSchema,
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
} from '@opencrane/protocol-agents-shared';
import type { SharedAssistantCreateCommand } from '@opencrane/protocol-agents-shared/types';

const command: SharedAssistantCreateCommand = {
  commandId: 'test-command', assistantId: 'team-assistant', groupId: 'sales',
  payingGroupId: 'support', name: 'Proposal assistant',
  grants: [{ resourceType: 'model', resourceId: 'active-model' }],
};
const row = {
  assistantId: command.assistantId, ownerId: command.groupId, kind: 'team',
  computerId: null, generation: 1, status: 'starting', changedAt: '2026-10-26T16:12:00Z',
  grants: command.grants, canStartSession: false, busy: false, extra: 'retained',
};

/** A session picker does not need administration data, even when the same route supplies it. */
function _readSessionChoices(): void
{
  const rows = [{ ...row, grants: 'unreadable', payingGroupId: command.payingGroupId }];
  const session = sessionAssistantListSchema.parse({ rows });
  expect(session.rows[0]?.payingGroupId).toBe(command.payingGroupId);
  expect(session.rows[0]).not.toHaveProperty('grants');
  expect(session.rows[0]).not.toHaveProperty('extra');
  expect(sharedAssistantListSchema.safeParse({ rows }).success).toBe(false);
  const invalid = [{ ...row, canStartSession: 'yes' }];
  expect(sessionAssistantListSchema.safeParse({ rows: invalid }).success).toBe(false);
}

function readAssistantChoices() {
  const rows = [row];
  expect(sharedAssistantListSchema.parse({ rows })).toEqual({ rows });
  const privateRow = { ...row, kind: 'personal' };
  expect(sharedAssistantListSchema.safeParse({ rows: [privateRow] }).success).toBe(false);
  const models = [{ id: 'active-model', extra: 1 }, { id: 'old-model', retired: true }];
  expect(sharedAssistantModelsSchema.parse({ models })).toEqual({ models });
}

function distinguishStatus() {
  const receipt = {
    assistantId: command.assistantId, changeId: command.commandId, status: 'appended', sequence: 1,
  };
  expect(sharedAssistantReceiptSchema.parse(receipt)).toEqual(receipt);
  expect(sharedAssistantChangeSchema.safeParse(receipt).success).toBe(false);
  const projection = { content: 'current', iam: 'applying' };
  const change = { ...receipt, projection };
  expect(sharedAssistantChangeSchema.parse(change)).toEqual(change);
  const unknown = { ...receipt, projection: { ...projection, iam: 'unknown' } };
  expect(sharedAssistantChangeSchema.safeParse(unknown).success).toBe(false);
}

it('checks shared assistant and model lists without dropping extra row fields', readAssistantChoices);
it('requires content and permission progress only for a status reply', distinguishStatus);
it('checks the session fields and drops private administration data', _readSessionChoices);

/** Show a saved grant even when its identifier cannot be used to grant access today. */
function readsEarlierGrantIds()
{
  const toolServer = 'mcp_server';
  const olderGrant = { resourceType: toolServer, resourceId: 'legacy.server' } as const;
  const assistant = { ...row, grants: [olderGrant] };
  const list = sharedAssistantListSchema.parse({ rows: [assistant] });
  const saved = list.rows[0]?.grants;
  assert.deepEqual(saved, [olderGrant]);
}

it('keeps an earlier tool server identifier in the admin list', readsEarlierGrantIds);
