/** @file Keep a request to prepare routes distinct from the running gateway’s acknowledgement. */
import { assert, it } from 'vitest';

import {
  gatewayConfigurationSchema, gatewayObservationSchema, mcpConfigurationObservationSchema,
} from '@opencrane/events-tools-gateway';

const recordDigest = 'a'.repeat(64);
const configDigest = 'b'.repeat(64);
const fragmentDigest = 'c'.repeat(64);
const processRef = '42404221-1bcf-4275-9e26-6aa66c57edaa';
const observedAt = '2026-10-14T00:00:00.000Z';
const changeRef = 'publication-1';
const generation = 1;
const rendererVersion = '1';
const loaded = 'loaded';
const identity = { generation, recordDigest, configDigest, processRef, observedAt };

/** A request may carry an empty catalogue, but cannot stand in for a live acknowledgement. */
function checksRequestedConfiguration()
{
  const fields = { changeRef, generation, rendererVersion, recordDigest } as const;
  const request = { ...fields, members: [] };
  const saved = gatewayConfigurationSchema.parse(request);
  assert.deepEqual(saved, request);
  const wrongVersion = { ...request, rendererVersion: '2' };
  const upperCase = { ...request, recordDigest: 'A'.repeat(64) };
  const tooShort = { ...request, recordDigest: 'a'.repeat(63) };
  const initial = { ...request, generation: 0 };
  const extra = { ...request, processRef };
  for (const input of [wrongVersion, upperCase, tooShort, initial, extra])
  {
    const checked = gatewayConfigurationSchema.safeParse(input);
    assert.isFalse(checked.success);
  }
  const observation = gatewayObservationSchema.safeParse(request);
  assert.isFalse(observation.success);
}

/** Keep one process identity on the gateway observation and the matching server receipt. */
function checksObservedConfiguration()
{
  const observation = { ...identity, outcome: loaded } as const;
  const server = {
    ...identity,
    serverId: 'notes',
    changeRef,
    sourceSequence: 4,
    reviewRevision: 3,
    fragmentDigest,
  };
  const gateway = gatewayObservationSchema.parse(observation);
  const published = mcpConfigurationObservationSchema.parse(server);
  assert.deepEqual(gateway, observation);
  assert.deepEqual(published, server);
  const extra = gatewayObservationSchema.safeParse(server);
  const incomplete = mcpConfigurationObservationSchema.safeParse(observation);
  assert.isFalse(extra.success);
  assert.isFalse(incomplete.success);
  const pending = 'pending';
  const unconfirmed = { ...observation, outcome: pending };
  const invalid = gatewayObservationSchema.safeParse(unconfirmed);
  assert.isFalse(invalid.success);
}

it('rejects malformed requests and requires a separate observation', checksRequestedConfiguration);
it('distinguishes gateway confirmations from individual server receipts', checksObservedConfiguration);
