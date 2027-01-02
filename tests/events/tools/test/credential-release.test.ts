/** @file Compare saved tool releases with personal, company and older audit checks. */
import { assert, it } from 'vitest';

import {
  companyCredentialReleaseSchema,
  legacyCredentialReleaseSchema,
  toolCredentialReleaseSchema,
} from '@opencrane/events-tools-credentials/release';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';

import { getEventDefinition } from '@opencrane/events/event-lookup';

const personalAccount = 'personal';
const companyAccount = 'company';

/** Provide a complete personal release for tests of the event registry. */
const toolCredentialReleaseExample: PersonalCredentialRelease = {
  requestId: 'request', permitId: 'permit', connectionId: 'connection', profileId: 'profile',
  leaseId: 'lease', generation: 1, purpose: 'tool_call', userId: 'member', ownerId: 'member',
  ownerKind: personalAccount, assistantId: 'assistant', computerId: 'computer', computerGeneration: 1,
  conversationId: 'conversation', turnId: 'turn', threadId: 'thread', serverId: 'server',
  toolName: 'read', profileRevision: 1, selectionRevision: 2, policyRevision: 3,
  argumentsDigest: 'a'.repeat(64), scopeDigest: 'b'.repeat(64), accountDigest: 'c'.repeat(64),
  issuedAt: 1_800_000_000_000, expiresAt: 1_800_000_030_000,
};

const definition = getEventDefinition('credential.released');
assert.isDefined(definition);
const schema = definition.dataSchema;

function normalRelease()
{
  const registered = schema.parse(toolCredentialReleaseExample);
  const checked = toolCredentialReleaseSchema.parse(registered);
  assert.deepEqual(checked, toolCredentialReleaseExample);
  for (const field of Object.keys(toolCredentialReleaseExample)) {
    const missing = { ...toolCredentialReleaseExample };
    Reflect.deleteProperty(missing, field);
    const result = schema.safeParse(missing);
    assert.isFalse(result.success, field);
  }
}
it('requires every normal-call binding in the registry example', normalRelease);

function legacyRelease()
{
  const legacy = { requestId: 'request', permitId: 'permit', connectionId: 'connection',
    profileId: 'profile', leaseId: 'lease', generation: 1 };
  const registered = schema.parse(legacy);
  const checked = legacyCredentialReleaseSchema.parse(registered);
  assert.deepEqual(checked, legacy);
  const release = toolCredentialReleaseSchema.safeParse(legacy);
  assert.isFalse(release.success);
}
it('keeps legacy audit readable without accepting it as a bound release', legacyRelease);

function companyRelease()
{
  const digest = 'a'.repeat(64);
  const record = {
    ...toolCredentialReleaseExample,
    ownerKind: companyAccount,
    routineId: 'routine',
    occurrenceId: 'occurrence',
    companyAccountId: 'account',
    payingGroupId: 'group',
    connectionRevision: 1,
    schemaDigest: digest,
    toolRevision: digest,
    approvalId: digest,
    rootId: 'root',
    destinationDigest: digest,
  } as const;
  const registered = schema.parse(record);
  const checked = companyCredentialReleaseSchema.parse(registered);
  assert.deepEqual(checked, record);
  const missing = { ...record, approvalId: undefined };
  const refusal = schema.safeParse(missing);
  assert.isFalse(refusal.success);
}
it('requires approval for the recorded company call', companyRelease);

function strictRelease(patch: (typeof invalidReleases)[number])
{
  const input = { ...toolCredentialReleaseExample, ...patch };
  const result = schema.safeParse(input);
  assert.isFalse(result.success);
}
const invalidReleases = [{ purpose: 'discovery' }, { purpose: 'identity_check' }, { ownerKind: companyAccount },
  { generation: 0 }, { expiresAt: 1.5 }, { credential: 'private-secret-canary' },
  { arguments: 'private-secret-canary' }, { workerId: 'worker' }];
const checkRelease = it.each(invalidReleases);
checkRelease('refuses incomplete or out-of-scope release data %j', strictRelease);
