import { expect, it } from 'vitest';
import {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
  type SharedAssistantCreateCommand,
} from '../src/index.ts';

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
