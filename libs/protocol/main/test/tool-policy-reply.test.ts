import { expect, it } from 'vitest';
import {
  appendReceiptSchema, chatAppendReceiptSchema, personalToolChoiceReceiptSchema,
  readSavedToolPolicy, toolPolicySchema,
} from '../src/index.ts';

function savedReply() {
  const policy = toolPolicySchema.parse({
    serverId: 'fixture', sequence: 6, connectionId: 'connection',
    accountMode: 'none', published: true, tools: [],
  });
  const reply = { status: 'appended', policy, extra: true };
  expect(readSavedToolPolicy(reply)).toEqual(policy);
  function uncertain() {
    readSavedToolPolicy({ ...reply, status: 'unknown' });
  }
  function missingPolicy() {
    readSavedToolPolicy({ status: 'appended' });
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
  expect(chatAppendReceiptSchema).toBe(appendReceiptSchema);
  expect(personalToolChoiceReceiptSchema).toBe(appendReceiptSchema);
  const receipt = { status: 'appended', sequence: 3 };
  const reply = { ...receipt, extra: true };
  for (const schema of [chatAppendReceiptSchema, personalToolChoiceReceiptSchema])
  {
    expect(schema.parse(reply)).toEqual(receipt);
    expect(schema.safeParse({ ...receipt, status: 'confirmed' }).success).toBe(false);
    for (const sequence of [0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1, '3'])
    {
      expect(schema.safeParse({ ...receipt, sequence }).success).toBe(false);
    }
  }
}

it('accepts only positive saved positions for chat and personal choices', acceptsRecordedPositions);
