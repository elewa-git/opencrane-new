/** @file Check the discovery, review, mode change and publication records read during replay. */
import { assert, it } from 'vitest';

import {
  mcpCatalogueCheckedDataSchema,
  mcpServerDiscoveredDataSchema,
  mcpToolsChangedDataSchema,
  ToolDiscoveryEventType,
} from '../src/discovery.ts';
import { mcpPublicationIntentDataSchema, mcpServerPublishedDataSchema } from '../src/publication.ts';
import {
  mcpServerReviewedDataSchema,
  mcpToolModeSetDataSchema,
  ToolReviewEventType,
} from '../src/review.ts';

/** Keep a hosted start and an inspection distinct from changes to the catalogue. */
function savedDiscoveryEvents()
{
  const savedNames = {
    HostedStartObserved: 'mcp.hosted_start_observed',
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
    Unpublished: 'mcp.server_unpublished',
  });
}

it('retains each saved review, mode and publication event name', savedReviewEvents);

const noAccount = 'none';
const digest = 'a'.repeat(64);
const discovery = { serverId: 'tools', toolCount: 1, schemaDigest: digest };
const inspectionTime = '2026-10-17T09:00:00.000Z';
const inspection = { checkedAt: inspectionTime, expiresAt: '2026-10-17T09:05:00.000Z' };
const inspectionResults = {
  Unchanged: 'unchanged',
  Failed: 'failed',
  Unavailable: 'catalogue_watch_unavailable',
} as const;
const unchanged = { serverId: 'tools', schemaDigest: digest, outcome: inspectionResults.Unchanged };

/** Keep undated discoveries readable and enforce the inspection window on both dated records. */
function checksInspectionTime()
{
  assert.deepEqual(mcpServerDiscoveredDataSchema.parse(discovery), discovery);
  const undatedRenewal = mcpCatalogueCheckedDataSchema.safeParse(unchanged);
  assert.isFalse(undatedRenewal.success);
  const immediate = { checkedAt: inspectionTime, expiresAt: inspectionTime };
  for (const times of [immediate, inspection]) {
    const reported = { ...discovery, ...times };
    const renewed = { ...unchanged, ...times };
    assert.deepEqual(mcpServerDiscoveredDataSchema.parse(reported), reported);
    assert.deepEqual(mcpCatalogueCheckedDataSchema.parse(renewed), renewed);
  }
  const invalidTimes = [
    { checkedAt: inspectionTime },
    { expiresAt: inspection.expiresAt },
    { ...inspection, expiresAt: '2026-10-17T08:59:59.999Z' },
    { ...inspection, expiresAt: '2026-10-17T09:05:00.001Z' },
  ];
  for (const times of invalidTimes) {
    const reported = { ...discovery, ...times };
    const renewed = { ...unchanged, ...times };
    const first = mcpServerDiscoveredDataSchema.safeParse(reported);
    const later = mcpCatalogueCheckedDataSchema.safeParse(renewed);
    assert.isFalse(first.success);
    assert.isFalse(later.success);
  }
}

/** A failure records a reason, never a renewal or a fresh catalogue digest. */
function checksFailedInspection()
{
  const failed = {
    serverId: 'tools',
    checkedAt: inspectionTime,
    outcome: inspectionResults.Failed,
    reason: inspectionResults.Unavailable,
  };
  assert.deepEqual(mcpCatalogueCheckedDataSchema.parse(failed), failed);
  const extraExpiry = { ...failed, ...inspection };
  const wrongDigest = { ...failed, schemaDigest: digest };
  const noReason = { ...failed, reason: undefined };
  const extraReason = { ...unchanged, ...inspection, reason: failed.reason };
  for (const input of [extraExpiry, wrongDigest, noReason, extraReason]) {
    const record = mcpCatalogueCheckedDataSchema.safeParse(input);
    assert.isFalse(record.success);
  }
}

const reviewExamples = {
  Padded: '  Find a contact  ',
  Trimmed: 'Find a contact',
  Blank: '    ',
};
const toolReview = {
  action: reviewExamples.Padded,
  consequence: 'Display the saved name',
  targetArgument: 'name',
  fields: ['name'],
};
const reportedTool = { name: 'lookup', revision: digest, reviewed: true, review: toolReview };

/** Preserve the saved review defaults and reject hidden or malformed arguments. */
function checksSavedReview()
{
  const report = { ...discovery, tools: [reportedTool] };
  const parsed = mcpServerDiscoveredDataSchema.parse(report);
  const expected = { ...toolReview, action: reviewExamples.Trimmed, stepUp: false };
  assert.deepEqual(parsed.tools?.[0]?.review, expected);
  const tooMany = Array<string>(21);
  tooMany.fill('name');
  const invalidReviews = [
    { ...toolReview, action: reviewExamples.Blank },
    { ...toolReview, consequence: 'x'.repeat(501) },
    { ...toolReview, fields: [] },
    { ...toolReview, fields: ['1name'] },
    { ...toolReview, fields: tooMany },
    { ...toolReview, extra: true },
  ];
  for (const invalid of invalidReviews) {
    const tool = { ...reportedTool, review: invalid };
    const input = { ...discovery, tools: [tool] };
    const result = mcpServerDiscoveredDataSchema.safeParse(input);
    assert.isFalse(result.success);
  }
}

/** Compare digests alone or with a complete replacement catalogue. */
function checksChangedCatalogue()
{
  const changed = {
    serverId: 'tools',
    previousSchemaDigest: 'b'.repeat(64),
    newSchemaDigest: digest,
  };
  const replacement = { ...changed, catalogue: discovery };
  const extra = { ...changed, reviewed: true };
  assert.deepEqual(mcpToolsChangedDataSchema.parse(changed), changed);
  assert.deepEqual(mcpToolsChangedDataSchema.parse(replacement), replacement);
  const invalid = mcpToolsChangedDataSchema.safeParse(extra);
  assert.isFalse(invalid.success);
}

it('accepts exactly five minutes and refuses even one millisecond more', checksInspectionTime);
it('keeps failed inspections separate from renewals', checksFailedInspection);
it('preserves the defaults and field checks on saved tool reviews', checksSavedReview);
it('reads changed catalogues with or without a replacement snapshot', checksChangedCatalogue);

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
