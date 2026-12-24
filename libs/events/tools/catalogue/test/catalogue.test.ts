/** @file Check the saved review, mode change and publication formats seen by replay. */
import { assert, it } from 'vitest';

import { mcpPublicationIntentDataSchema, mcpServerPublishedDataSchema } from '../src/publication.ts';
import { mcpServerReviewedDataSchema, mcpToolModeSetDataSchema } from '../src/review.ts';

const digest = 'a'.repeat(64);
const review = {
  serverId: 'tools',
  catalogueDigest: digest,
  connectionId: 'account',
  policyRevision: 1,
  reviewedBy: 'admin',
};

function acceptsAccountChoices()
{
  for (const accountMode of ['none', 'personal', 'company']) {
    const record = { ...review, accountMode, tools: [] };
    const result = mcpServerReviewedDataSchema.safeParse(record);
    assert.isTrue(result.success);
  }
  const invalid = { ...review, accountMode: 'unverified', tools: [] };
  assert.isFalse(mcpServerReviewedDataSchema.safeParse(invalid).success);
}

function checksToolModes()
{
  for (const mode of ['allow', 'ask', 'block', 'deny']) {
    const tool = { name: 'lookup', revision: digest, reviewDigest: digest, mode };
    const record = { ...review, accountMode: 'none', tools: [tool] };
    const earlier = { serverId: 'tools', toolName: 'lookup', setBy: 'admin', mode };
    const accepted = mode !== 'deny';
    assert.equal(mcpServerReviewedDataSchema.safeParse(record).success, accepted);
    assert.equal(mcpToolModeSetDataSchema.safeParse(earlier).success, accepted);
  }
}

function checksPublication()
{
  const earlier = { serverId: 'tools', publishedBy: 'admin' };
  const current = {
    ...earlier,
    commandId: 'publish',
    expectedSequence: 2,
    reviewRevision: 1,
    fragmentDigest: digest,
  };
  assert.deepEqual(mcpServerPublishedDataSchema.parse(earlier), earlier);
  assert.deepEqual(mcpServerPublishedDataSchema.parse(current), current);
  assert.deepEqual(mcpPublicationIntentDataSchema.parse(current), current);
  assert.isFalse(mcpPublicationIntentDataSchema.safeParse(earlier).success);
}

it('checks the account mode selected during a review', acceptsAccountChoices);
it('uses the same modes for reviews and earlier tool changes', checksToolModes);
it('requires the reviewed revision for new publication requests only', checksPublication);
