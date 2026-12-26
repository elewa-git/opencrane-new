/** @file Check the access generation and writer of each saved tool service observation. */

import { assert, it } from 'vitest';

import { parseEventByType } from '@opencrane/events/parse';

const startRequested = 'mcp.instance_start_requested';
const starting = 'starting';
const instanceObserved = 'mcp.instance_observed';
const systemPrincipal = 'system';
const humanPrincipal = 'human';

const instanceId = 'f881c4329e9b65a9d225a3598a1f5a0f572307d8c8e1e3884528802df17f3523';
const start = {
  siloId: 'silo_1', userId: 'member_1', profileId: 'profile_1', serverId: 'server_1',
  startupAccessGeneration: 1, instanceId, connectionId: 'connection_1',
  imageDigest: 'a'.repeat(64), installGeneration: 1, upstreamBindingDigest: 'b'.repeat(64),
  workloadSpecDigest: 'c'.repeat(64), runGeneration: 1, changeRef: 'start_1',
  requestedAt: '2026-10-11T12:00:00Z', deadline: '2026-10-11T12:00:20Z',
};
const event = {
  id: 'event_1', type: startRequested, source: 'opencrane-server',
  silo: 'silo_1', subject: `mcp-instance-${instanceId}`, time: start.requestedAt,
  data: start,
};

function checksStartupAccessGeneration()
{
  const result = parseEventByType(event);
  assert.isTrue(result.success);
  if (!result.success)
    throw new Error('Valid instance start was refused');
  assert.deepEqual(result.event.data, start);

  const invalidGenerations = [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '1'];
  for (const startupAccessGeneration of invalidGenerations)
  {
    const data = { ...start, startupAccessGeneration };
    const invalid = { ...event, data };
    assert.isFalse(parseEventByType(invalid).success);
  }
  const extraField = { ...start, credentialGeneration: 1 };
  const extra = { ...event, data: extraField };
  assert.isFalse(parseEventByType(extra).success);
}

it('accepts only a positive integer startup access generation and no extra fields',
  checksStartupAccessGeneration);

function checksObservationWriter()
{
  const data = { instanceId, runGeneration: 1, startChangeRef: start.changeRef,
    podUid: 'pod_1', workloadSpecDigest: start.workloadSpecDigest,
    state: starting, expectedSequence: 1 };
  const observed = { ...event, type: instanceObserved, data,
    commandId: 'observe_1', principal: { kind: systemPrincipal, id: 'worker_1' } };
  assert.isTrue(parseEventByType(observed).success);
  const human = { ...observed, principal: { kind: humanPrincipal, id: 'member_1' } };
  assert.isFalse(parseEventByType(human).success);
  const missingId = { ...observed, commandId: undefined };
  assert.isFalse(parseEventByType(missingId).success);
}
it('requires a system writer and change id for observations with a checked revision',
  checksObservationWriter);
