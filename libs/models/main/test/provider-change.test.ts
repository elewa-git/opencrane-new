/** @file Verify which provider retries can recover a saved change without a second write. */

import { assert, it } from 'vitest';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { commandBody } from '../src/selection/providers/provider-change.ts';
import {
  ProviderConflict, providerCommandSchema, providerSecretRef, reconcileProvider,
} from '../src/selection/providers/providers.ts';

/** Keep the recorded examples independent of changes to the command and event definitions. */
const ProviderExample = {
  Human: 'human',
  Created: 'provider.created',
  KeySaved: 'provider.key_saved',
  VerificationRecorded: 'provider.verification_recorded',
  Reachability: 'reachability',
  Passed: 'pass',
  Key: 'key',
} as const;

const providerId = 'primary';
const commandId = 'save-key';
const changedBy = 'alice';
const revision = 2;
const silo = 'test';
const secretRef = providerSecretRef(silo, providerId, commandId);
const data = { providerId, revision, changedBy, secretRef };
const principal = { kind: ProviderExample.Human, id: changedBy };
const request = {
  commandId, silo, subject: 'provider-primary', type: ProviderExample.KeySaved, data, principal,
};
const attempted = serverEvent(request);

/** Allow a store to return the same fields in a different order and with its original event ID. */
function recoverSavedKey()
{
  const reordered = { secretRef, changedBy, revision, providerId };
  const savedRequest = { ...request, data: reordered };
  const saved = { sequence: 9, event: serverEvent(savedRequest) };
  reconcileProvider(saved, attempted);
}

/** A free check omits reservation fields on the wire even if the writer supplied undefined. */
function recoverFreeCheck()
{
  const check = {
    providerId, revision, changedBy, attemptId: 'free-check',
    kind: ProviderExample.Reachability, outcome: ProviderExample.Passed,
  };
  const verification = { ...request, type: ProviderExample.VerificationRecorded, data: check };
  const event = serverEvent(verification);
  const saved = { sequence: 10, event };
  const result = { ...check, reservationId: undefined, settledCents: undefined };
  const attemptedCheck = { ...event, data: result };
  reconcileProvider(saved, attemptedCheck);
}

/** Keep a reused ID from returning someone else's receipt or acknowledging another key. */
function expectConflict(event: EventEnvelope)
{
  const saved = { sequence: 9, event };
  function reconcile()
  {
    reconcileProvider(saved, attempted);
  }
  assert.throws(reconcile, ProviderConflict);
}

/** Check the saved identity and payload separately so that one cannot stand in for the other. */
function rejectOtherChanges()
{
  const otherPrincipal = { ...principal, id: 'bob' };
  const otherReference = providerSecretRef(silo, providerId, 'replacement');
  const changes = [
    { ...attempted, principal: otherPrincipal },
    { ...attempted, data: { ...data, changedBy: 'bob' } },
    { ...attempted, data: { ...data, secretRef: otherReference } },
    { ...attempted, data: { ...data, revision: 3 } },
    { ...attempted, data: { ...data, extra: true } },
    { ...attempted, subject: 'provider-secondary' },
    { ...attempted, silo: 'other' },
    { ...attempted, commandId: 'replace-key' },
    { ...attempted, type: ProviderExample.Created },
  ];
  for (const change of changes)
    expectConflict(change);
}

/** Reject non-JSON data even if a caller bypassed the HTTP parser. */
function rejectNonJson()
{
  const body = { providerId, commandId, nested: [new Date()] };
  const result = commandBody.safeParse(body);
  assert.isFalse(result.success);
}

/** Keep the established key format, including the original digest input and length. */
function checkReference()
{
  const expected = 'secret:provider-701a3b531749e9768f2f28133dd54db0d63cc5aaba580edaffc3adc059da5042';
  assert.equal(secretRef, expected);
  const command = {
    action: ProviderExample.Key, providerId, commandId, secretRef, expectedRevision: 1,
  } as const;
  const checked = providerCommandSchema.parse(command);
  assert.deepEqual(checked, command);
  const malformed = { ...command, secretRef: expected + '0' };
  const rejected = providerCommandSchema.safeParse(malformed);
  assert.isFalse(rejected.success);
}

it('recovers the original provider key even when storage reordered fields', recoverSavedKey);
it('matches a free check whose absent reservation was omitted on the wire', recoverFreeCheck);
it('rejects a provider retry for another identity or changed payload', rejectOtherChanges);
it('checks nested command values before exposing them to a provider handler', rejectNonJson);
it('keeps existing references usable without accepting a longer name', checkReference);
