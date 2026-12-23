import { expect, it } from 'vitest';
import { isReadyPublication, toolPolicySchema } from '../src/index.ts';

function publicationReceipt() {
  const status = {
    status: 'ready', changeRef: 'publication', generation: 1,
    fragmentDigest: 'a'.repeat(64), recordDigest: 'b'.repeat(64), configDigest: 'c'.repeat(64),
    requestedAt: new Date(Date.now() - 2000).toISOString(),
    observedAt: new Date(Date.now() - 1000).toISOString(),
  };
  const policy = toolPolicySchema.parse({
    serverId: 'fixture', sequence: 6, policyRevision: 2, reviewRevision: 4,
    connectionId: 'connection', accountMode: 'none', published: true, tools: [],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  expect(isReadyPublication(status, policy)).toBe(true);
  expect(isReadyPublication(status, policy, true)).toBe(false);
  expect(isReadyPublication({ ...status, recordDigest: 'invalid' }, policy)).toBe(false);
  expect(isReadyPublication({ ...status, generation: 0 }, policy)).toBe(false);
}

it('requires complete receipt evidence and respects the intent requirement', publicationReceipt);
