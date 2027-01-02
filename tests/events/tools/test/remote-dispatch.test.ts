/** @file Check the records that distinguish a tool dispatch start from its outcome. */
import { assert, it } from 'vitest';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import {
  ToolAdmissionEventType,
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  mcpDispatchAdmittedDataSchema,
  toolDispatchRecordedDataSchema,
  toolDispatchStartId,
  toolDispatchStartedDataSchema,
} from '@opencrane/events-tools-calls/dispatch';

// Keep the saved wire values independent of the production choices under test.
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

const definition = getEventDefinition('tool.dispatch_recorded')!;
const example = toolDispatchRecordedDataSchema.parse(definition.example);
const adapter = { decisionId: '00000000-0000-4000-8000-000000000001',
  startId: '00000000-0000-4000-8000-000000000001:tool-dispatch-started',
  connectionId: 'installed', generation: 1, recordDigest: 'a'.repeat(64), reviewRevision: 1 };

/** Keep the dispatch start tied to the request even when a different decision approved it. */
function checksStartId()
{
  const requestId = '00000000-0000-4000-8000-000000000002';
  const expected = '00000000-0000-4000-8000-000000000002:tool-dispatch-started';
  assert.strictEqual(toolDispatchStartId(requestId), expected);
}

it('uses the recorded request ID for the dispatch start', checksStartId);

function checksAdmission()
{
  const admitted = getEventDefinition('mcp.dispatch_admitted');
  assert.strictEqual(ToolAdmissionEventType.DispatchAdmitted, 'mcp.dispatch_admitted');
  assert.isDefined(admitted);
  assert.strictEqual(admitted.dataSchema, mcpDispatchAdmittedDataSchema);

  const saved = {
    serverId: 'service', connectionId: 'account', requestId: 'call',
    toolName: 'service.lookup', toolRevision: 'a'.repeat(64),
    schemaDigest: 'b'.repeat(64), generation: 'instance-1',
  };
  const permitted = admitted.dataSchema.safeParse(saved);
  assert.isTrue(permitted.success);
  const missingRevision = { ...saved, toolRevision: undefined };
  const invalid = admitted.dataSchema.safeParse(missingRevision);
  assert.isFalse(invalid.success);
}
it('registers admission against the reviewed tool and schema', checksAdmission);

function checksAdapterEvidence()
{
  const response = {
    ...example,
    outcome: outcomes.Responded,
    evidence: evidence.AdapterResponseReceived,
    adapter,
  };
  assert.isTrue(toolDispatchRecordedDataSchema.safeParse(response).success);
  const uncertain = {
    ...response,
    outcome: outcomes.OutcomeUnknown,
    evidence: evidence.AdapterTransportUncertain,
  };
  assert.isTrue(toolDispatchRecordedDataSchema.safeParse(uncertain).success);
  const invalid = [
    { ...response, adapter: undefined }, { ...response, outcome: outcomes.NotDispatched },
    { ...uncertain, outcome: outcomes.Responded }, { ...example, adapter },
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
  const refused = {
    ...example,
    outcome: outcomes.NotDispatched,
    evidence: evidence.AdapterDispatchRefused,
    adapter,
  };
  assert.isTrue(toolDispatchRecordedDataSchema.safeParse(refused).success);
  const invalid = [
    { ...refused, adapter: undefined },
    { ...refused, outcome: outcomes.Responded },
    { ...refused, outcome: outcomes.OutcomeUnknown },
    { ...refused, requestId: '00000000-0000-4000-8000-000000000002' },
  ];
  for (const value of invalid) {
    assert.isFalse(toolDispatchRecordedDataSchema.safeParse(value).success);
  }
}
it('binds proved remote non-dispatch to the original start', checksUnsentAdapterEvidence);

function checksWireValues()
{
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
