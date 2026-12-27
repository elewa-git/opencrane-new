import { expect, it } from 'vitest';
import { isReadyPublication, toolPublicationStatusSchema } from '../src/tool-publication.ts';
import { toolPolicySchema } from '@opencrane/protocol/integrations';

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

function validatesPublicationProgress()
{
  const changeRef = 'publication';
  for (const status of ['applying', 'unknown'])
  {
    const progress = { status, changeRef };
    expect(toolPublicationStatusSchema.parse({ ...progress, extra: true })).toEqual(progress);
    expect(toolPublicationStatusSchema.safeParse({ status }).success).toBe(false);
    expect(toolPublicationStatusSchema.safeParse({ status, changeRef: 'a/b' }).success).toBe(false);
  }
  expect(toolPublicationStatusSchema.parse({ status: 'disabled' })).toEqual({ status: 'disabled' });
  expect(toolPublicationStatusSchema.safeParse({ status: 'ready', changeRef }).success).toBe(false);
}

it('requires a usable change reference and complete ready evidence', validatesPublicationProgress);
