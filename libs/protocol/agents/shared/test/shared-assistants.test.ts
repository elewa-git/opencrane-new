import { assert, it } from 'vitest';
import {
  sessionAssistantListSchema, sharedAssistantNameLength,
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
} from '@opencrane/protocol-agents-shared';
import type { SharedAssistantCreateCommand } from '@opencrane/protocol-agents-shared/types';

// Keep wire examples independent of the choices used by the validators.
const example = {
  Model: 'model',
  ToolServer: 'mcp_server',
  Team: 'team',
  Personal: 'personal',
  Starting: 'starting',
  Appended: 'appended',
  Current: 'current',
  Applying: 'applying',
  Unsupported: 'unknown',
} as const;

const command: SharedAssistantCreateCommand = {
  commandId: 'test-command', assistantId: 'team-assistant', groupId: 'sales',
  payingGroupId: 'support', name: 'Proposal assistant',
  grants: [{ resourceType: example.Model, resourceId: 'active-model' }],
};
const row = {
  assistantId: command.assistantId, ownerId: command.groupId, kind: example.Team,
  computerId: null, generation: 1, status: example.Starting, changedAt: '2026-10-26T16:12:00Z',
  grants: command.grants, canStartSession: false, busy: false, extra: 'retained',
};

/** A session picker does not need administration data, even when the same route supplies it. */
function readSessionChoices()
{
  const rows = [{ ...row, grants: 'unreadable', payingGroupId: command.payingGroupId }];
  const session = sessionAssistantListSchema.parse({ rows });
  const choice = session.rows[0];
  assert.isDefined(choice);
  assert.equal(choice.payingGroupId, command.payingGroupId);
  assert.notProperty(choice, 'grants');
  assert.notProperty(choice, 'extra');
  const administration = sharedAssistantListSchema.safeParse({ rows });
  assert.isFalse(administration.success);
  const invalid = [{ ...row, canStartSession: 'yes' }];
  const rejected = sessionAssistantListSchema.safeParse({ rows: invalid });
  assert.isFalse(rejected.success);
}

/** Keep extra fields from newer servers and refuse a personal assistant on this list. */
function readAssistantChoices()
{
  const rows = [row];
  const choices = sharedAssistantListSchema.parse({ rows });
  assert.deepEqual(choices, { rows });
  const privateRow = { ...row, kind: example.Personal };
  const rejected = sharedAssistantListSchema.safeParse({ rows: [privateRow] });
  assert.isFalse(rejected.success);
  const models = [{ id: 'active-model', extra: 1 }, { id: 'old-model', retired: true }];
  const options = sharedAssistantModelsSchema.parse({ models });
  assert.deepEqual(options, { models });
}

/** Check the initial receipt separately from the later progress reply. */
function distinguishStatus()
{
  const receipt = {
    assistantId: command.assistantId,
    changeId: command.commandId,
    status: example.Appended,
    sequence: 1,
  };
  const saved = sharedAssistantReceiptSchema.parse(receipt);
  assert.deepEqual(saved, receipt);
  const incomplete = sharedAssistantChangeSchema.safeParse(receipt);
  assert.isFalse(incomplete.success);
  const projection = { content: example.Current, iam: example.Applying };
  const change = { ...receipt, projection };
  const progress = sharedAssistantChangeSchema.parse(change);
  assert.deepEqual(progress, change);
  const invalid = { ...receipt, projection: { ...projection, iam: example.Unsupported } };
  const rejected = sharedAssistantChangeSchema.safeParse(invalid);
  assert.isFalse(rejected.success);
}

it('checks shared assistant and model lists without dropping extra row fields', readAssistantChoices);
it('requires content and permission progress only for a status reply', distinguishStatus);
it('checks the session fields and drops private administration data', readSessionChoices);

/** Show a saved grant even when its identifier cannot be used to grant access today. */
function readsEarlierGrantIds()
{
  const olderGrant = { resourceType: example.ToolServer, resourceId: 'legacy.server' } as const;
  const assistant = { ...row, grants: [olderGrant] };
  const list = sharedAssistantListSchema.parse({ rows: [assistant] });
  const saved = list.rows[0]?.grants;
  assert.deepEqual(saved, [olderGrant]);
}

it('keeps an earlier tool server identifier in the admin list', readsEarlierGrantIds);

/** Keep the draft limit independent of the validator used by the implementation. */
function assistantNameLimits(): void
{
  assert.equal(sharedAssistantNameLength.minimum, 1);
  assert.equal(sharedAssistantNameLength.maximum, 200);
}

it('offers the existing assistant name bounds to the creation form', assistantNameLimits);
