import { assert, expect, it } from 'vitest';
import {
  readSavedToolPolicy, toolPolicySchema,
} from '../src/index.ts';
import { appendReceiptSchema } from '@opencrane/protocol/append-receipt';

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
  const receipt = { status: 'appended', sequence: 3 };
  const reply = { ...receipt, extra: true };
  const checked = appendReceiptSchema.parse(reply);
  assert.deepEqual(checked, receipt);
  const wrongStatus = { ...receipt, status: 'confirmed' };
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
