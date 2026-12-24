import { expect, it } from 'vitest';
import { accountResponseSchema } from '../src/members.ts';

const group = { name: 'Workshop', membershipSource: 'local' };
const account = {
  name: null, email: null, provider: 'Single sign-on',
  role: 'member', groups: [group], assistant: 'provisioning', next: 'survey',
};

function readAccount() {
  expect(accountResponseSchema.parse(account)).toEqual(account);
  const assigned = {
    ...account, name: 'Jo', email: 'jo@example.test', assistant: 'assigned', next: 'persona',
  };
  expect(accountResponseSchema.parse(assigned)).toEqual(assigned);
}

function rejectAdditionalData() {
  const member = { ...account, memberId: 'another-person' };
  const withGrant = { ...account, groups: [{ ...group, grants: [] }] };
  expect(accountResponseSchema.safeParse(member).success).toBe(false);
  expect(accountResponseSchema.safeParse(withGrant).success).toBe(false);
}

function rejectUnboundedMembership() {
  const groups = Array.from<typeof group>({ length: 100 }).fill(group);
  expect(accountResponseSchema.safeParse({ ...account, groups }).success).toBe(true);
  groups.push(group);
  expect(accountResponseSchema.safeParse({ ...account, groups }).success).toBe(false);
}

function rejectUnknownStates() {
  expect(accountResponseSchema.safeParse({ ...account, role: 'visitor' }).success).toBe(false);
  expect(accountResponseSchema.safeParse({ ...account, next: '/admin' }).success).toBe(false);
  expect(accountResponseSchema.safeParse({ ...account, assistant: 'ready' }).success).toBe(false);
}

it('allows absent claims without guessing a name or email', readAccount);
it('rejects private ids and group permissions', rejectAdditionalData);
it('limits group details to the same 100 entries as the member directory', rejectUnboundedMembership);
it('rejects unknown roles, destinations and claims of chat readiness', rejectUnknownStates);

it('allows the group list to be pending independently of other account details', () => {
  const pending = { ...account, groups: null };
  expect(accountResponseSchema.parse(pending)).toEqual(pending);
});
