/** @file Compare example tool publication messages with the replies an administrator can trust. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { toolPolicySchema } from '@opencrane/protocol/integrations';

import {
  isReadyPublication,
  toolPublicationCommandSchema,
  toolPublicationStatusSchema,
} from '../src/tool-publication.ts';

const example = {
  Ready: 'ready',
  Applying: 'applying',
  Unknown: 'unknown',
  Disabled: 'disabled',
  Account: 'none',
} as const;
const changeRef = 'publication';
const oneSecondMs = 1_000;
const twoSecondsMs = 2_000;
const oneMinuteMs = 60_000;
const digestLength = 64;

/** Keep all example times relative to the same moment. */
function timestamp(milliseconds: number)
{
  const date = new Date(milliseconds);
  return date.toISOString();
}

/** Treat a saved review and the loaded configuration as separate facts. */
function publicationReceipt()
{
  const now = Date.now();
  const status = {
    status: example.Ready,
    changeRef,
    generation: 1,
    fragmentDigest: 'a'.repeat(digestLength),
    recordDigest: 'b'.repeat(digestLength),
    configDigest: 'c'.repeat(digestLength),
    requestedAt: timestamp(now - twoSecondsMs),
    observedAt: timestamp(now - oneSecondMs),
  };
  const saved = {
    serverId: 'fixture', sequence: 6, policyRevision: 2, reviewRevision: 4,
    connectionId: 'connection', accountMode: example.Account, published: true, tools: [],
    expiresAt: timestamp(now + oneMinuteMs),
  };
  const policy = toolPolicySchema.parse(saved);
  const invalidDigest = { ...status, recordDigest: 'invalid' };
  const missingGeneration = { ...status, generation: 0 };
  const future = { ...status, observedAt: timestamp(now + oneMinuteMs) };
  const beforeRequest = { ...status, observedAt: timestamp(now - oneMinuteMs) };
  const expired = { ...policy, expiresAt: timestamp(now - oneSecondMs) };

  assert.equal(isReadyPublication(status, policy), true);
  assert.equal(isReadyPublication(status, policy, true), false);
  assert.equal(isReadyPublication(invalidDigest, policy), false);
  assert.equal(isReadyPublication(missingGeneration, policy), false);
  assert.equal(isReadyPublication(future, policy), false);
  assert.equal(isReadyPublication(beforeRequest, policy), false);
  assert.equal(isReadyPublication(status, expired), false);
}

it('requires complete receipt evidence and respects the intent requirement', publicationReceipt);

/** Retain the original change reference while dropping unrelated reply fields. */
function validatesPublicationProgress()
{
  for (const status of [example.Applying, example.Unknown])
  {
    const progress = { status, changeRef };
    const extras = { ...progress, extra: true };
    const missing = { status };
    const malformed = { status, changeRef: 'a/b' };
    const withoutReference = toolPublicationStatusSchema.safeParse(missing);
    const invalidReference = toolPublicationStatusSchema.safeParse(malformed);

    assert.deepEqual(toolPublicationStatusSchema.parse(extras), progress);
    assert.equal(withoutReference.success, false);
    assert.equal(invalidReference.success, false);
  }
  const disabled = { status: example.Disabled };
  const incomplete = { status: example.Ready, changeRef };
  const missingEvidence = toolPublicationStatusSchema.safeParse(incomplete);

  assert.deepEqual(toolPublicationStatusSchema.parse(disabled), disabled);
  assert.equal(missingEvidence.success, false);
}

it('requires a usable change reference and complete ready evidence', validatesPublicationProgress);

/** Preserve the position and review a person saw, without trusting a caller to name the reviewer. */
function publicationCommand()
{
  const command = { commandId: changeRef, expectedSequence: 2, reviewRevision: 1 };
  const negative = { ...command, expectedSequence: -1 };
  const missingReview = { ...command, reviewRevision: 0 };
  const ownIdentity = { ...command, publishedBy: 'owner' };
  const rejectedPosition = toolPublicationCommandSchema.safeParse(negative);
  const rejectedReview = toolPublicationCommandSchema.safeParse(missingReview);
  const rejectedIdentity = toolPublicationCommandSchema.safeParse(ownIdentity);

  assert.deepEqual(toolPublicationCommandSchema.parse(command), command);
  assert.equal(rejectedPosition.success, false);
  assert.equal(rejectedReview.success, false);
  assert.equal(rejectedIdentity.success, false);
}

it('binds a publication command to the saved review without an author override', publicationCommand);
