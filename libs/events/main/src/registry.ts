/** @file Collect the event definitions used for validation, replay and catalogue checks. */
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { DecisionEventType } from '@opencrane/events-decisions';
import { ConversationEventType } from './chat-event-type.ts';
import { addonRequestEvents } from './addon-requests.ts';
import { egressDomainsEvent } from './egress-domains.ts';
import { agentNativeRequestRefusedDataSchema } from './native-request.ts';
import { agentCommandRanDataSchema } from './command-activity.ts';
import { approvalCancelledDataSchema } from '@opencrane/events-tools-approvals';
import { childPublicationEvent } from './child-publication.ts';
import { childRequestEvents } from './child-request.ts';
import {
  gatewayConfigurationEvent,
  gatewayObservationEvent,
  mcpConfigurationObservationEvent,
} from './gateway-configuration.ts';
import { memoryContextEvent } from './memory-context.ts';
import { privateReportEvents } from './private-reports.ts';
import { surveyEvents } from './survey.ts';
import { routineEvents, modernRoutineExamples } from './routine-events.ts';
import * as routines from './routines.ts';
import { egressEvents } from './egress.ts';

import { takeoverEvents, takeoverStartedLeaseDataSchema,
  takeoverEndedWithProofDataSchema } from './takeover.ts';
import { conversationArchiveSetDataSchema, conversationReadAdvancedDataSchema }
  from './conversation.ts';
import {
  memoryWrittenExample,
  memoryWrittenDataSchema,
  memoryCorrectedDataSchema,
  memoryForgottenDataSchema,
  memoryMaintenanceBoundDataSchema,
  memoryCleanupRecordedDataSchema,
  memoryMaintenanceRecordedDataSchema,
} from './memory.ts';
import { modernDelegationExample } from './delegation.ts';
import { ownershipEvents } from './ownership-events.ts';
import { providerEvents } from './provider-events.ts';
import { auditEvents } from './audit-events.ts';
import { mcpEvents } from './mcp-events.ts';
import { mcpInstanceEvents } from './mcp-instance.ts';
import { decisionEvents } from './decision-events.ts';
import { fileEvents } from './file-events.ts';
import { budgetEvents } from './budget-events.ts';
// The event-type registry: every event type named in
// docs/architecture/events.md, in code. This is the contract CI checks:
// scripts/check-event-catalogue.mjs fails the build if this list and the
// catalogue's tables ever disagree, in either direction.
//
// Each entry names:
// - the stream-type prefix the event belongs to (the "Streams" table,
//   e.g. `member-<user>`);
// - a strict zod schema for its `data`;
// - `example`: one valid `data` value, used by the generated tests in
//   test/generated-examples.test.ts.
import { event, type EventDefinition } from './definition.ts';
import { bridgeEvents } from './bridge-events.ts';
import { identityEvents } from './identity-events.ts';
import {
  approvalDecidedDataSchema,
  approvalExpiredDataSchema,
  approvalUsedDataSchema,
} from '@opencrane/events-tools-approvals/decision';
import {
  effectObservedDataSchema,
  messagePostedDataSchema,
} from './examples.ts';
import * as data from './data.ts';
import { toolDispatchRecordedDataSchema } from './tool-dispatch.ts';

const DIGEST_EXAMPLE = '0123456789abcdef'.repeat(4);

type MaintenanceRecord = ReturnType<typeof memoryMaintenanceRecordedDataSchema.parse>;
const maintenanceRecordedExample: MaintenanceRecord = {
  scopeId: memoryWrittenExample.scopeId,
  nightId: DIGEST_EXAMPLE,
  batchKey: DIGEST_EXAMPLE,
  inputRevision: DIGEST_EXAMPLE,
  date: '2026-10-12',
  bindingRevision: 1,
  memberId: 'alice',
  acceptedCapCents: 100,
  intendedAt: '2026-10-12T02:00:00.000Z',
  selectedAt: '2026-10-12T02:00:00.000Z',
  inputRefs: [],
  reviewedPosition: 0,
  action: 'no_changes', reason: null,
};

/** Keep one definition and one valid example for each event in the published catalogue. */
export const eventRegistry: readonly EventDefinition[] = [
  memoryContextEvent,
  ...childRequestEvents,
  childPublicationEvent,
  event('memory.maintenance_recorded', 'scope',
    'One scope night was claimed or refused without dispatch.', memoryMaintenanceRecordedDataSchema,
    maintenanceRecordedExample),
  event('memory.maintenance_bound', 'scope',
    'A member accepted the nightly cap and chose a memory maintenance binding.',
    memoryMaintenanceBoundDataSchema,
    { scopeId: memoryWrittenExample.scopeId, scopeKind: 'person', ownerId: 'alice',
      memberId: 'alice', assistantId: 'assistant_1', payingGroupId: 'team_1',
      enabled: true, acceptedCapCents: 100, revision: 1 }),
  ...surveyEvents,
  ...providerEvents,
  ...fileEvents,
  ...identityEvents,
  ...ownershipEvents,
  ...decisionEvents,
  ...auditEvents,
  ...egressEvents,
  egressDomainsEvent,

  ...bridgeEvents,
  ...takeoverEvents,
  // Assistants and computers
  event(
    'assistant.created',
    'assistant',
    'A personal or team assistant was created (usually reacting to member.joined).',
    data.assistantCreatedDataSchema,
    { assistantId: 'asst_1', ownerId: 'mem_1', kind: 'personal' },
  ),
  event(
    'assistant.settings_changed',
    'assistant',
    "An owner or admin changed an assistant's model, persona or tools.",
    data.assistantSettingsChangedDataSchema,
    { assistantId: 'asst_1', changedBy: 'mem_1', changedFields: ['model'] },
  ),
  event(
    'computer.claimed',
    'computer',
    'The server committed a computer claim and token id for reconciliation.',
    data.computerClaimedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', sandboxUid: 'sandbox-uid-1', generation: 1, tokenId: 'token:1' },
  ),
  event(
    'computer.ready',
    'computer',
    'The reconciler observed a ready Pod and delivered its committed credential.',
    data.computerReadyDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', generation: 1 },
  ),
  event(
    'computer.suspended',
    'computer',
    'The server committed suspension intent for an idle computer.',
    data.computerSuspendedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1' },
  ),
  event(
    'computer.resumed',
    'computer',
    'The server committed resume intent and a rotated computer token id.',
    data.computerResumedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', generation: 1, tokenId: 'token:2' },
  ),
  event(
    'computer.lost',
    'computer',
    "The computer's Pod disappeared unexpectedly.",
    data.computerLostDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1' },
  ),
  event(
    'computer.retired',
    'computer',
    'The computer was retired and its snapshots are due for deletion.',
    data.computerRetiredDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1' },
  ),
  event(
    'takeover.started',
    'computer',
    'A person started a live-view takeover of a computer.',
    data.takeoverStartedDataSchema.or(takeoverStartedLeaseDataSchema),
    { assistantId: 'asst_1', computerId: 'computer_1', requestedBy: 'mem_1' },
  ),
  event(
    'takeover.ended',
    'computer',
    'A live-view takeover ended and control returned to the agent.',
    data.takeoverEndedDataSchema.or(takeoverEndedWithProofDataSchema),
    { assistantId: 'asst_1', computerId: 'computer_1', endedBy: 'mem_1' },
  ),
  event(
    'toolset.changed',
    'toolset',
    'An admin published a computer profile whose tools differ: a new image or changed Codex built-in tool settings.',
    data.toolsetChangedDataSchema,
    {
      profileId: 'profile_default',
      imageDigest: `sha256:${DIGEST_EXAMPLE}`,
      codexVersion: '0.46.0',
      builtInTools: [
        { tool: 'shell', enabled: true },
        { tool: 'apply_patch', enabled: true },
        { tool: 'web_search', enabled: false },
        { tool: 'view_image', enabled: true },
        { tool: 'spawn_agent', enabled: true },
      ],
      inventoryDigest: DIGEST_EXAMPLE.split('').reverse().join(''),
      publishedBy: 'mem_1',
    },
  ),

  // Conversations and agent activity
  event('conversation.archive_set', 'chat-state', 'A person set their archive choice.',
    conversationArchiveSetDataSchema,
    { conversationId: 'conv_1', memberId: 'mem_1', joinEventId: 'join_1', archived: true }),
  event('conversation.read_advanced', 'chat-state', 'A person advanced their read position.',
    conversationReadAdvancedDataSchema, { conversationId: 'conv_1', memberId: 'mem_1',
      joinEventId: 'join_1', throughPosition: 1, throughEventId: 'event_1' }),
  event(
    ConversationEventType.Created,
    'conversation',
    'A private, human or shared child conversation was started.',
    data.conversationCreatedDataSchema,
    { conversationId: 'conv_1', assistantId: 'asst_1', createdBy: 'mem_1', mode: 'agent_session' },
  ),
  event(
    'participant.added',
    'participation',
    'Someone was added to a conversation.',
    data.participantAddedDataSchema,
    { conversationId: 'conv_1', participantId: 'mem_2', addedBy: 'mem_1' },
  ),
  event(
    'participant.removed',
    'participation',
    'Someone was removed from a conversation.',
    data.participantRemovedDataSchema,
    { conversationId: 'conv_1', participantId: 'mem_2', removedBy: 'mem_1' },
  ),
  event(
    'message.posted',
    'conversation',
    'A person, or the system for a routine, posted a message into a conversation.',
    messagePostedDataSchema,
    {
      conversationId: 'conv_1',
      authorId: 'alice',
      authorKind: 'human',
      utterance: 'Hello',
      contentType: 'text',
    },
  ),
  event(
    ComputerReportType.TurnStarted,
    'conversation',
    'The bridge reported that the assistant started a turn.',
    data.agentTurnStartedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', assistantId: 'asst_1' },
  ),
  event(
    ComputerReportType.TurnCompleted,
    'conversation',
    'The bridge reported that a turn finished.',
    data.agentTurnCompletedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1' },
  ),
  event(
    ComputerReportType.TurnFailed,
    'conversation',
    'The bridge reported a failed turn, or close cleanup ended waiting work.',
    data.agentTurnFailedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', reason: 'model_error' },
  ),
  ...privateReportEvents,
  event(
    ComputerReportType.ReasoningSummarised,
    'conversation',
    'The bridge reported a reasoning summary for a turn.',
    data.agentReasoningSummarisedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', utterance: 'Hello' },
  ),
  event(
    ComputerReportType.CommandRan,
    'conversation',
    'The bridge reported a command the agent ran, with its exit status.',
    agentCommandRanDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', commandDigest: DIGEST_EXAMPLE, exitCode: 0 },
  ),
  event(
    ComputerReportType.ToolCallStarted,
    'conversation',
    'The bridge reported that a tool call started, without its arguments.',
    data.agentToolCallStartedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', callId: 'call_1',
      serverId: 'mcp_1', toolName: 'write' },
  ),
  event(
    ComputerReportType.ToolCallFinished,
    'conversation',
    'The bridge reported that a tool call finished, without its result or error text.',
    data.agentToolCallFinishedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', callId: 'call_1',
      serverId: 'mcp_1', toolName: 'write', status: 'completed', durationMs: 75 },
  ),
  event(
    'agent.file_changed',
    'conversation',
    'The bridge reported a file the agent changed in its workspace.',
    data.agentFileChangedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', path: 'notes/summary.md', changeType: 'created' },
  ),
  event(
    'conversation.closed',
    'participation',
    'A conversation was closed; the computer should stop work on it.',
    data.conversationClosedDataSchema,
    { conversationId: 'conv_1', closedBy: 'mem_1' },
  ),

  event(ComputerReportType.NativeConsentRefused, 'conversation',
    'The bridge refused an unsupported native consent request without granting permission.',
    data.agentNativeConsentRefusedDataSchema, {
      conversationId: 'conv_1', turnId: 'turn_1', nativeRequestId: '17',
      serverName: 'oc_0123456789', serverId: 'mcp_1', reason: 'unsupported_native_consent',
    }),

  event(ComputerReportType.NativeRequestRefused, 'conversation',
    'The bridge refused a native request without saving its command or prompt.',
    agentNativeRequestRefusedDataSchema, {
      conversationId: 'conv_1', turnId: 'turn_1', nativeRequestId: '19',
      requestKind: 'shell', outcome: 'declined',
    }),

  // Tools, approvals and effects
  event(DecisionEventType.ToolDispatchRecorded, 'decision',
    'The gateway or models process recorded a tool outcome, with permit-bound remote evidence.',
    toolDispatchRecordedDataSchema, {
      conversationId: 'conv_1', turnId: 'turn_1', callId: 'call_1',
      serverId: 'mcp_1', toolName: 'write', requestId: '00000000-0000-4000-8000-000000000001',
      logicalRequestId: DIGEST_EXAMPLE, startedAt: '2026-10-09T00:00:00.000Z',
      durationMs: 75, outcome: 'not_dispatched', evidence: 'connection_refused',
    }),
  event('approval.retry_requested', 'approval', 'The requester authorised the unchanged request again.',
    approvalExpiredDataSchema, { approvalId: 'appr_1' }),
  event(
    'tool.approval_requested',
    'approval',
    'The decision service refused a call in "Ask" mode and opened an approval.',
    data.toolApprovalRequestedDataSchema,
    {
      approvalId: 'appr_1',
      conversationId: 'conv_1',
      turnId: 'turn_1',
      assistantId: 'asst_1',
      tool: 'odoo.write',
      argumentsDigest: DIGEST_EXAMPLE,
      requesterId: 'mem_1', serverId: 'mcp_1', toolRevision: DIGEST_EXAMPLE, schemaDigest: DIGEST_EXAMPLE,
      connectionId: 'installed', profile: 'none', policySequence: 1, digestVersion: 'lossless-json-v1',
      expiresAt: '2026-10-04T00:00:00.000Z', stepUp: false, review: 'Reviewed tool call', reviewDigest: DIGEST_EXAMPLE,
    },
  ),
  event(
    'approval.decided',
    'approval',
    'A person approved or rejected a pending tool call.',
    approvalDecidedDataSchema,
    { approvalId: 'appr_1', decision: 'approved', decidedBy: 'mem_1' },
  ),
  event(
    'approval.expired',
    'approval',
    'An approval timed out before anyone decided it.',
    approvalExpiredDataSchema,
    { approvalId: 'appr_1' },
  ),
  event('approval.cancelled', 'approval', 'The logical turn or reviewed binding closed, or takeover cancelled unused consent.',
    approvalCancelledDataSchema, { approvalId: 'appr_1', cancelReason: 'turn_ended' }),
  event(
    'approval.used',
    'approval',
    'A single-use approval was consumed by its matching retry.',
    approvalUsedDataSchema,
    { approvalId: 'appr_1', permitId: 'permit_1' },
  ),
  event(
    'effect.observed',
    'effect',
    'The gateway observed an external call (model, tool or web) complete.',
    effectObservedDataSchema,
    {
      permitId: 'permit_1',
      computerId: 'computer_1',
      tool: 'odoo.read',
      destination: 'orders.example.com',
      costCents: 2,
      outcome: 'success',
    },
  ),
  event(
    'effect.uncertain',
    'effect',
    "An effect's outcome is unknown after a settle timeout or a lost computer.",
    data.effectUncertainDataSchema,
    { permitId: 'permit_1', computerId: 'computer_1', reason: 'settle_timeout' },
  ),
  event(
    'effect.resolved',
    'effect',
    'A person resolved an uncertain effect.',
    data.effectResolvedDataSchema,
    { permitId: 'permit_1', reservationId: 'res_1', resolvedBy: 'mem_1', outcome: 'settled', settledCents: 180,
      evidence: [{ kind: 'provider_receipt', reference: 'receipt_1', digest: '0'.repeat(64), amountCents: 180 }] },
  ),

  ...mcpEvents, gatewayConfigurationEvent, gatewayObservationEvent, mcpConfigurationObservationEvent,
  ...mcpInstanceEvents,

  ...budgetEvents,

  // Company brain
  event(
    'memory.written',
    'scope',
    'The brain MCP wrote a memory into a permission scope.',
    memoryWrittenDataSchema,
    memoryWrittenExample,
  ),
  event(
    'memory.corrected',
    'scope',
    'The brain MCP corrected an existing memory.',
    memoryCorrectedDataSchema,
    { scopeId: 'scope_1', memoryId: 'memory_1', ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0', keyId: 'key:2' },
  ),
  event(
    'memory.forgotten',
    'scope',
    "A memory was hidden by a tombstone before its revision keys are deleted.",
    memoryForgottenDataSchema,
    { schemaVersion: 1, scopeId: memoryWrittenExample.scopeId, scopeKind: 'person',
      ownerId: 'alice', memoryId: 'memory_1', expectedRevision: 1, revision: 2 },
  ),
  event('memory.cleanup_recorded', 'scope',
    'The worker verified memory cleanup or recorded that retries ran out.',
    memoryCleanupRecordedDataSchema,
    { schemaVersion: 1, scopeId: memoryWrittenExample.scopeId, scopeKind: 'person',
      ownerId: 'alice', changeId: 'forget-root', outcome: 'completed' }),
  event(
    'memory.consolidated',
    'scope',
    'A dreaming job consolidated memories for one scope.',
    data.memoryConsolidatedDataSchema,
    { scopeId: 'scope_1', consolidationId: 'consolidation_1', memoryIds: ['memory_1', 'memory_2'] },
  ),
  event(
    'scope.promotion_requested',
    'scope',
    'Someone asked to promote memory from one scope to a wider one.',
    data.scopePromotionRequestedDataSchema,
    { scopeId: 'scope_1', targetScopeId: 'scope_team_1', requestedBy: 'mem_1' },
  ),
  event(
    'scope.promoted',
    'scope',
    'An approver promoted memory to a wider scope.',
    data.scopePromotedDataSchema,
    { scopeId: 'scope_1', targetScopeId: 'scope_team_1', approvedBy: 'mem_2' },
  ),

  // Routines and delegation
  event(
    'routine.created',
    'routine',
    'A person created a scheduled routine.',
    routines.routineCreatedSchema,
    modernRoutineExamples.saved,
  ),
  event(
    'routine.updated',
    'routine',
    'A person changed a scheduled routine.',
    routines.routineUpdatedSchema,
    modernRoutineExamples.saved,
  ),
  event(
    'routine.paused',
    'routine',
    'A person paused a scheduled routine.',
    routines.routinePausedSchema,
    modernRoutineExamples.control,
  ),
  event(
    'routine.resumed',
    'routine',
    'A person resumed a paused routine.',
    routines.routineResumedSchema,
    modernRoutineExamples.control,
  ),
  event(
    'routine.retired',
    'routine',
    'A person retired a scheduled routine.',
    routines.routineRetiredSchema,
    modernRoutineExamples.control,
  ),
  event(
    'routine.due',
    'routine',
    'The server recorded a frozen occurrence; no work is started.',
    routines.routineDueDataSchema,
    modernRoutineExamples.due,
  ),
  ...routineEvents,
  ...addonRequestEvents,
  event(
    'delegation.started',
    'delegation',
    'The server recorded a native task binding; older computer pairs remain readable.',
    data.delegationStartedDataSchema,
    modernDelegationExample,
  ),
  event(
    'delegation.completed',
    'delegation',
    'A delegated task finished; cancellation stays separate from success and failure.',
    data.delegationCompletedDataSchema,
    { version: 1, delegationId: 'child', outcome: 'completed',
      terminalEvidence: { eventId: 'closed', position: 4 } },
  ),

  // Security
  event(
    'security.alert_raised',
    'security',
    'A reaction raised a security alert for admins to review.',
    data.securityAlertRaisedDataSchema,
    { alertId: 'alert_1', severity: 'high', reason: 'effect_without_permit' },
  ),
];
