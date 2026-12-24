/** @file Check the records that distinguish a tool dispatch start from its outcome. */
import { assert, it } from 'vitest';
import { getEventDefinition } from '../src/event-lookup.ts';
import {
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  toolDispatchRecordedDataSchema,
  toolDispatchStartedDataSchema,
} from '../src/tool-dispatch.ts';

const definition = getEventDefinition('tool.dispatch_recorded')!;
const example = toolDispatchRecordedDataSchema.parse(definition.example);
const adapter = { decisionId: '00000000-0000-4000-8000-000000000001',
  startId: '00000000-0000-4000-8000-000000000001:tool-dispatch-started',
  connectionId: 'installed', generation: 1, recordDigest: 'a'.repeat(64), reviewRevision: 1 };

function checksAdapterEvidence()
{
  const response = { ...example, outcome: 'responded', evidence: 'adapter_response_received',
    adapter };
  assert.isTrue(toolDispatchRecordedDataSchema.safeParse(response).success);
  const uncertain = { ...response, outcome: 'outcome_unknown', evidence: 'adapter_transport_uncertain' };
  assert.isTrue(toolDispatchRecordedDataSchema.safeParse(uncertain).success);
  const invalid = [
    { ...response, adapter: undefined }, { ...response, outcome: 'not_dispatched' },
    { ...uncertain, outcome: 'responded' }, { ...example, adapter },
    { ...response, adapter: { ...adapter, generation: 0 } },
    { ...response, adapter: { ...adapter, startId: 'unrelated' } },
    { ...response, requestId: '00000000-0000-4000-8000-000000000002' },
    { ...response, adapter: { ...adapter, url: 'https://external.example.test' } },
  ];
  for (const value of invalid) {
    assert.isFalse(toolDispatchRecordedDataSchema.safeParse(value).success);
  }
}
it('requires strict adapter bindings and matching remote outcomes', checksAdapterEvidence);

function checksUnsentAdapterEvidence()
{
  const refused = { ...example, outcome: 'not_dispatched',
    evidence: 'adapter_dispatch_refused', adapter };
  assert.isTrue(toolDispatchRecordedDataSchema.safeParse(refused).success);
  const invalid = [
    { ...refused, adapter: undefined },
    { ...refused, outcome: 'responded' },
    { ...refused, outcome: 'outcome_unknown' },
    { ...refused, requestId: '00000000-0000-4000-8000-000000000002' },
  ];
  for (const value of invalid) {
    assert.isFalse(toolDispatchRecordedDataSchema.safeParse(value).success);
  }
}
it('binds proved remote non-dispatch to the original start', checksUnsentAdapterEvidence);

function checksWireValues()
{
  const outcomes = {
    NotDispatched: 'not_dispatched',
    Responded: 'responded',
    OutcomeUnknown: 'outcome_unknown',
  };
  const evidence = {
    ConnectionRefused: 'connection_refused',
    DispatchRefused: 'dispatch_refused',
    ResponseReceived: 'response_received',
    TransportUncertain: 'transport_uncertain',
    AdapterResponseReceived: 'adapter_response_received',
    AdapterTransportUncertain: 'adapter_transport_uncertain',
    AdapterDispatchRefused: 'adapter_dispatch_refused',
  };
  const fields = toolDispatchRecordedDataSchema.shape;
  assert.deepEqual(ToolDispatchOutcome, outcomes);
  assert.deepEqual(ToolDispatchEvidence, evidence);
  assert.deepEqual(fields.outcome.options, Object.values(outcomes));
  assert.deepEqual(fields.evidence.options, Object.values(evidence));
}

it('keeps the recorded outcomes and evidence readable on replay', checksWireValues);

/** Replay starts saved before remote tools existed and refuse unrecognised adapters. */
function checksStartedDispatch()
{
  const startDefinition = getEventDefinition('tool.dispatch_started')!;
  assert.strictEqual(startDefinition.dataSchema, toolDispatchStartedDataSchema);
  const start = {
    requestId: '00000000-0000-4000-8000-000000000001',
    serverId: 'mcp_1',
    connectionId: 'installed',
    generation: 1,
    recordDigest: 'a'.repeat(64),
    reviewRevision: 1,
  };
  const remote = { ...start, adapter: 'remote_https' };
  const unsupported = { ...start, adapter: 'other' };
  const invalid = { ...remote, generation: 0 };
  assert.isTrue(startDefinition.dataSchema.safeParse(start).success);
  assert.isTrue(startDefinition.dataSchema.safeParse(remote).success);
  assert.isFalse(startDefinition.dataSchema.safeParse(unsupported).success);
  assert.isFalse(startDefinition.dataSchema.safeParse(invalid).success);
}

it('recognises local and remote starts and rejects invalid bindings', checksStartedDispatch);
