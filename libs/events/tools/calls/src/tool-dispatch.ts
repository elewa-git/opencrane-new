/** @file Validate what the gateway knows about a tool call when it saves the dispatch result. */
import { z } from 'zod';

import { digestSchema, id } from '@opencrane/events-fields';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isToolCallText } from './tool-call.ts';

/** Name the admission recorded on the MCP server stream before a tool can run. */
export const ToolAdmissionEventType = {
  /** Order one accepted call against policy changes without changing a grant or tool choice. */
  DispatchAdmitted: 'mcp.dispatch_admitted',
} as const;

/** Identify starts whose results only the remote HTTPS adapter can confirm. */
export const remoteDispatchAdapter = 'remote_https';

const adapterName = z.literal(remoteDispatchAdapter);
const integer = z.int();
const revision = integer.positive();
const text = z.string();
const toolText = text.refine(isToolCallText);
const maximumSavedNameLength = 200;
const nonemptyName = text.min(1);
const admittedToolName = nonemptyName.max(maximumSavedNameLength);

/** Match the admitted call to the exact reviewed revision, account and running server. */
export const mcpDispatchAdmittedDataSchema = z.strictObject({
  serverId: recordIdSchema,
  connectionId: recordIdSchema,
  requestId: id,
  toolName: admittedToolName,
  toolRevision: digestSchema,
  schemaDigest: digestSchema,
  generation: recordIdSchema,
});

/** Match a consumed permit to its exact connection and reviewed gateway generation. */
export const toolDispatchStartedDataSchema = z.strictObject({
  requestId: z.uuid(),
  serverId: recordIdSchema,
  connectionId: recordIdSchema,
  generation: revision,
  recordDigest: digestSchema,
  reviewRevision: revision,
  adapter: adapterName.optional(),
});

/** Tell a reader whether the gateway can prove the tool received the request. */
export const ToolDispatchOutcome = {
  /** The gateway or adapter stopped before sending the request. */
  NotDispatched: 'not_dispatched',
  /** A response arrived, even if the tool reported an error. */
  Responded: 'responded',
  /** The request may have reached the tool, so a retry could repeat an action. */
  OutcomeUnknown: 'outcome_unknown',
} as const;

/** Preserve the observation that led the gateway to record a dispatch outcome. */
export const ToolDispatchEvidence = {
  /** The connection failed before the gateway could send the call. */
  ConnectionRefused: 'connection_refused',
  /** The gateway declined to send the call. */
  DispatchRefused: 'dispatch_refused',
  /** The gateway received the tool's response. */
  ResponseReceived: 'response_received',
  /** The gateway lost contact without learning whether the tool ran. */
  TransportUncertain: 'transport_uncertain',
  /** The adapter reported a response for this request. */
  AdapterResponseReceived: 'adapter_response_received',
  /** The adapter could not tell whether the tool ran. */
  AdapterTransportUncertain: 'adapter_transport_uncertain',
  /** The adapter confirmed that it did not send the call. */
  AdapterDispatchRefused: 'adapter_dispatch_refused',
} as const;

/** Match an approval and its dispatch to the same tool in the same conversation turn. */
export const toolCallFields = {
  /** Identify the conversation that requested the tool. */
  conversationId: recordIdSchema,
  /** Identify the assistant turn within the conversation. */
  turnId: recordIdSchema,
  /** Keep the provider's reference to this particular call. */
  callId: toolText,
  /** Identify the server selected to run the tool. */
  serverId: recordIdSchema,
  /** Name the tool requested from that server. */
  toolName: toolText,
};

const startFields = toolDispatchStartedDataSchema.shape;

/** Bind every dispatch receipt and credential check to the start of the same request. */
export function toolDispatchStartId(requestId: string)
{
  return `${requestId}:tool-dispatch-started`;
}

const adapterBinding = z.strictObject({
  decisionId: z.uuid(),
  startId: text.regex(/^[a-f0-9-]{36}:tool-dispatch-started$/u),
  connectionId: startFields.connectionId,
  generation: startFields.generation,
  recordDigest: startFields.recordDigest,
  reviewRevision: startFields.reviewRevision,
});

const recordedDispatch = z.strictObject({
  ...toolCallFields,
  requestId: startFields.requestId,
  logicalRequestId: digestSchema,
  approvalId: id.optional(),
  startedAt: z.iso.datetime(),
  durationMs: integer.nonnegative(),
  outcome: z.enum(Object.values(ToolDispatchOutcome)),
  evidence: z.enum(Object.values(ToolDispatchEvidence)),
  adapter: adapterBinding.optional(),
});

/** Require an adapter's evidence to name this request and agree with the reported outcome. */
function validAdapterEvidence(data: z.infer<typeof recordedDispatch>): boolean
{
  if (data.adapter && data.adapter.startId !== toolDispatchStartId(data.requestId)) {
    return false;
  }
  if (data.evidence === ToolDispatchEvidence.AdapterDispatchRefused) {
    return data.adapter !== undefined && data.outcome === ToolDispatchOutcome.NotDispatched;
  }
  if (data.evidence === ToolDispatchEvidence.AdapterResponseReceived) {
    return data.adapter !== undefined && data.outcome === ToolDispatchOutcome.Responded;
  }
  if (data.evidence === ToolDispatchEvidence.AdapterTransportUncertain) {
    return data.adapter !== undefined && data.outcome === ToolDispatchOutcome.OutcomeUnknown;
  }
  return data.adapter === undefined;
}

/** Reject a saved dispatch if its adapter evidence belongs to another request or outcome. */
export const toolDispatchRecordedDataSchema = recordedDispatch.refine(validAdapterEvidence);
