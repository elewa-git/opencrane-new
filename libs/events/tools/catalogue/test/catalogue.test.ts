/** @file Check the discovery, review, mode change and publication records read during replay. */
import { assert, it } from 'vitest';

import { ToolDiscoveryEventType } from '../src/discovery.ts';
import { mcpPublicationIntentDataSchema, mcpServerPublishedDataSchema } from '../src/publication.ts';
import {
  mcpServerReviewedDataSchema,
  mcpToolModeSetDataSchema,
  ToolReviewEventType,
} from '../src/review.ts';

/** Keep inspections distinct from the two events that change a catalogue. */
function savedDiscoveryEvents()
{
  const savedNames = {
    Discovered: 'mcp.server_discovered',
    ToolsChanged: 'mcp.tools_changed',
    Checked: 'mcp.catalogue_checked',
  };
  assert.deepEqual(ToolDiscoveryEventType, savedNames);
}

it('retains each saved discovery and inspection event name', savedDiscoveryEvents);

/** Keep the names already saved on the tool server stream readable on replay. */
function savedReviewEvents()
{
  assert.deepEqual(ToolReviewEventType, {
    Reviewed: 'mcp.server_reviewed',
    ModeSet: 'mcp.tool_mode_set',
    Published: 'mcp.server_published',
  });
}

it('retains each saved review, mode and publication event name', savedReviewEvents);

const noAccount = 'none';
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
  for (const accountMode of [noAccount, 'personal', 'company']) {
    const record = { ...review, accountMode, tools: [] };
    const result = mcpServerReviewedDataSchema.safeParse(record);
    assert.isTrue(result.success);
  }
  const unverified = 'unverified';
  const invalid = { ...review, accountMode: unverified, tools: [] };
  assert.isFalse(mcpServerReviewedDataSchema.safeParse(invalid).success);
}

function checksToolModes()
{
  const cases = [
    ['allow', true],
    ['ask', true],
    ['block', true],
    ['deny', false],
  ] as const;
  for (const [mode, accepted] of cases) {
    const tool = { name: 'lookup', revision: digest, reviewDigest: digest, mode };
    const record = { ...review, accountMode: noAccount, tools: [tool] };
    const earlier = { serverId: 'tools', toolName: 'lookup', setBy: 'admin', mode };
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
