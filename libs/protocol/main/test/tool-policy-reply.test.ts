/** @file Pin the save receipts and review suggestions that the browser receives. */
import { assert, expect, it } from 'vitest';
import { integrationFactsSchema, readSavedToolPolicy, toolPolicySchema } from '../src/integrations.ts';
import {
  modelAccessCandidatesQuerySchema,
  modelAccessCommandSchema,
  modelAccessGrantSchema,
  modelAccessReceiptSchema,
} from '@opencrane/protocol-models-access';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

// Keep these examples independent of the values exported by the validators.
const replies = {
  saved: 'appended',
  uncertain: 'unknown',
  unsupported: 'confirmed',
} as const;
const accounts = { none: 'none', personal: 'personal' } as const;
const choices = { allow: 'allow', ask: 'ask', block: 'block' } as const;

function savedReply()
{
  const policy = toolPolicySchema.parse({
    serverId: 'fixture', sequence: 6, connectionId: 'connection',
    accountMode: accounts.none, published: true, tools: [],
  });
  const reply = { status: replies.saved, policy, extra: true };
  expect(readSavedToolPolicy(reply)).toEqual(policy);
  function uncertain() {
    readSavedToolPolicy({ ...reply, status: replies.uncertain });
  }
  function missingPolicy() {
    readSavedToolPolicy({ status: replies.saved });
  }
  function missingRevision() {
    readSavedToolPolicy({ ...reply, policy: { ...policy, sequence: null } });
  }
  expect(uncertain).toThrow('The save reply did not include a policy');
  expect(missingPolicy).toThrow('The save reply did not include a policy');
  expect(missingRevision).toThrow();
}

it('accepts a valid appended tool policy and rejects incomplete replies', savedReply);

function acceptsRecordedPositions()
{
  const receipt = { status: replies.saved, sequence: 3 };
  const reply = { ...receipt, extra: true };
  const checked = appendReceiptSchema.parse(reply);
  assert.deepEqual(checked, receipt);
  const wrongStatus = { ...receipt, status: replies.unsupported };
  const refused = appendReceiptSchema.safeParse(wrongStatus);
  assert.isFalse(refused.success);
  for (const sequence of [0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1, '3'])
  {
    const damaged = { ...receipt, sequence };
    const result = appendReceiptSchema.safeParse(damaged);
    assert.isFalse(result.success);
  }
}

it('accepts only positive saved positions for chat and personal choices', acceptsRecordedPositions);

function checksToolSuggestions()
{
  const policy = {
    serverId: 'catalogue', sequence: 4, connectionId: 'connection',
    accountMode: accounts.personal, published: true,
  };
  const entry = {
    name: 'read', revision: 'current', reviewed: true, readOnly: true, mode: choices.block,
  };
  const cases = [
    [choices.ask, true],
    [choices.allow, true],
    [choices.block, false],
  ] as const;
  for (const [suggestion, accepted] of cases) {
    const tools = [{ ...entry, suggestion }];
    const result = toolPolicySchema.safeParse({ ...policy, tools });
    assert.equal(result.success, accepted);
  }

  const modeKeys = toolPolicySchema.shape.tools.element.shape.mode.enum;
  assert.deepEqual(modeKeys, choices);
}

it('keeps Block as a saved mode and accepts only Ask or Allow as suggestions', checksToolSuggestions);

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

function checkSavedMemberships()
{
  const grants = integrationFactsSchema.shape.allowedFor;
  const row = grants.shape.grants.element;
  const membership = row.shape.membershipStatus;
  const choices = membership.unwrap();
  const known = ['joined', 'invited', 'departed', 'unknown'] as const;
  assert.deepEqual(choices.options, [...known]);
  assert.isNull(membership.parse(null));
  assert.isFalse(membership.safeParse('unconfirmed').success);
  assert.deepEqual(grants.shape.iam.options, ['current', 'applying']);
}

it('reports membership and permission progress in saved grant facts', checkSavedMemberships);
