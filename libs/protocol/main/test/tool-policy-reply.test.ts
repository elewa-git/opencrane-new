import { expect, it } from 'vitest';
import { readSavedToolPolicy, toolPolicySchema } from '../src/index.ts';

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
