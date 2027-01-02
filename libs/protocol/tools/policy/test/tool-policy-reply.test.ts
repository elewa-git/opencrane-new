/** @file Pin the save receipts and review suggestions that the browser receives. */
import { assert, it } from 'vitest';
import { readSavedToolPolicy, toolPolicySchema } from '../src/integrations.ts';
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
  const saved = readSavedToolPolicy(reply);
  assert.deepEqual(saved, policy);
  function uncertain()
  {
    readSavedToolPolicy({ ...reply, status: replies.uncertain });
  }
  function missingPolicy()
  {
    readSavedToolPolicy({ status: replies.saved });
  }
  function missingRevision()
  {
    readSavedToolPolicy({ ...reply, policy: { ...policy, sequence: null } });
  }
  const error = 'The save reply did not include a policy';
  assert.throws(uncertain, error);
  assert.throws(missingPolicy, error);
  assert.throws(missingRevision);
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
