/** @file Collect the event definitions used for validation, replay and catalogue checks. */
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { DecisionEventType } from '@opencrane/events-decisions';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { addonRequestEvents } from '@opencrane/events-tools-requests';
import { egressDomainsEvent } from '@opencrane/events-egress/domains';
import { agentNativeRequestRefusedDataSchema }
  from '@opencrane/events-conversations-activity/native-request';
import { agentCommandRanDataSchema }
  from '@opencrane/events-conversations-activity/command-activity';
import { approvalCancelledDataSchema } from '@opencrane/events-tools-approvals';
import { childPublicationEvent } from '@opencrane/events-conversations-children/publication';
import { childRequestEvents } from '@opencrane/events-conversations-children/request';
import {
  gatewayConfigurationEvent,
  gatewayObservationEvent,
  mcpConfigurationObservationEvent,
} from '@opencrane/events-tools-gateway';
import { memoryContextEvent } from './memory-context.ts';
import { privateReportEvents } from '@opencrane/events-conversations-activity/private';
import { surveyEvents } from '@opencrane/events-agents-onboarding';
import { routineEvents, modernRoutineExamples } from './routine-events.ts';
import * as routines from './routines.ts';
import { egressEvents } from '@opencrane/events-egress';

import { takeoverEvents } from '@opencrane/events-computers-control/control';
import { conversationArchiveSetDataSchema, conversationReadAdvancedDataSchema }
  from '@opencrane/events-conversations/preferences';
import {
  MaintenanceAction,
  MaintenanceEventType,
  memoryWrittenExample,
  memoryWrittenDataSchema,
  memoryCorrectedDataSchema,
  memoryForgottenDataSchema,
  memoryMaintenanceBoundDataSchema,
  memoryCleanupRecordedDataSchema,
  memoryMaintenanceRecordedDataSchema,
} from './memory.ts';
import {
  DelegationEventType,
  DelegationOutcome,
  delegationCompletedDataSchema,
  delegationStartedDataSchema,
  modernDelegationExample,
} from '@opencrane/events-computers/delegation';
import { ownershipEvents } from '@opencrane/events-people-ownership';
import { providerEvents } from '@opencrane/events-models-providers';
import { auditEvents } from './audit-events.ts';
import { mcpEvents } from './mcp-events.ts';
import { mcpInstanceEvents } from '@opencrane/events-tools-instances';
import { decisionEvents } from '@opencrane/events-decisions/definitions';
import { fileEvents } from '@opencrane/events-files';
import { FileChangeType, FileEventType } from '@opencrane/events-files/names';
import { budgetEvents } from '@opencrane/events-budgets-records/definitions';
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
//   tests/events/registry/test/generated-examples.test.ts.
import { event } from '@opencrane/events-definitions';
import type { EventDefinition } from '@opencrane/events-definitions/types';
import { bridgeEvents, computerEvents } from './bridge-events.ts';
import { identityEvents } from '@opencrane/events-people-membership/records';
import {
  ApprovalEventType,
  approvalDecidedDataSchema,
  approvalExpiredDataSchema,
  approvalUsedDataSchema,
} from '@opencrane/events-tools-approvals/decision';
import {
  EffectEventType,
  effectObservedDataSchema,
  effectResolvedDataSchema,
  effectUncertainDataSchema,
} from '@opencrane/events-effects';
import { BuiltInTool, toolsetChangedDataSchema } from '@opencrane/events-computers/toolset';
import { agentFileChangedDataSchema } from '@opencrane/events-files/changes';
import {
  memoryConsolidatedDataSchema,
  scopePromotedDataSchema,
  scopePromotionRequestedDataSchema,
  securityAlertRaisedDataSchema,
} from './data.ts';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import {
  agentNativeConsentRefusedDataSchema,
  agentToolCallFinishedDataSchema,
  agentToolCallStartedDataSchema,
} from '@opencrane/events-conversations-activity/tool-activity';
import {
  conversationClosedDataSchema,
  conversationCreatedDataSchema,
  participantAddedDataSchema,
  participantRemovedDataSchema,
} from '@opencrane/events-conversations-membership';
import {
  agentReasoningSummarisedDataSchema,
  messagePostedDataSchema,
} from '@opencrane/events-conversations-turns/messages';
import {
  agentTurnCompletedDataSchema,
  agentTurnFailedDataSchema,
  agentTurnStartedDataSchema,
} from '@opencrane/events-conversations-turns/lifecycle';
import {
  AssistantEventType,
  assistantCreatedDataSchema,
  assistantSettingsChangedDataSchema,
} from '@opencrane/events-agents';
import { toolDispatchRecordedDataSchema } from '@opencrane/events-tools-calls/dispatch';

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
  action: MaintenanceAction.NoChanges, reason: null,
};

/** Keep one definition and one valid example for each event in the published catalogue. */
export const eventRegistry: readonly EventDefinition[] = [
  memoryContextEvent,
  ...childRequestEvents,
  childPublicationEvent,
  event(MaintenanceEventType.Recorded, 'scope',
    'One scope night was claimed or refused without dispatch.', memoryMaintenanceRecordedDataSchema,
    maintenanceRecordedExample),
  event(MaintenanceEventType.Bound, 'scope',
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
    AssistantEventType.Created,
    'assistant',
    'A personal or team assistant was created (usually reacting to member.joined).',
    assistantCreatedDataSchema,
    { assistantId: 'asst_1', ownerId: 'mem_1', kind: 'personal' },
  ),
  event(
    AssistantEventType.SettingsChanged,
    'assistant',
    "An owner or admin changed an assistant's model, persona or tools.",
    assistantSettingsChangedDataSchema,
    { assistantId: 'asst_1', changedBy: 'mem_1', changedFields: ['model'] },
  ),
  ...computerEvents,
  event(
    'toolset.changed',
    'toolset',
    'An admin published a computer profile whose tools differ: a new image or changed Codex built-in tool settings.',
    toolsetChangedDataSchema,
    {
      profileId: 'profile_default',
      imageDigest: `sha256:${DIGEST_EXAMPLE}`,
      codexVersion: '0.46.0',
      builtInTools: [
        { tool: BuiltInTool.Shell, enabled: true },
        { tool: BuiltInTool.ApplyPatch, enabled: true },
        { tool: BuiltInTool.WebSearch, enabled: false },
        { tool: BuiltInTool.ViewImage, enabled: true },
        { tool: BuiltInTool.SpawnAgent, enabled: true },
      ],
      inventoryDigest: DIGEST_EXAMPLE.split('').reverse().join(''),
      publishedBy: 'mem_1',
    },
  ),

  // Conversations and agent activity
  event(
    ConversationEventType.ArchiveSet,
    'chat-state',
    'A person set their archive choice.',
    conversationArchiveSetDataSchema,
    { conversationId: 'conv_1', memberId: 'mem_1', joinEventId: 'join_1', archived: true }),
  event(
    ConversationEventType.ReadAdvanced,
    'chat-state',
    'A person advanced their read position.',
    conversationReadAdvancedDataSchema, { conversationId: 'conv_1', memberId: 'mem_1',
      joinEventId: 'join_1', throughPosition: 1, throughEventId: 'event_1' }),
  event(
    ConversationEventType.Created,
    'conversation',
    'A private, human or shared child conversation was started.',
    conversationCreatedDataSchema,
    { conversationId: 'conv_1', assistantId: 'asst_1', createdBy: 'mem_1', mode: 'agent_session' },
  ),
  event(
    ConversationEventType.ParticipantAdded,
    'participation',
    'Someone was added to a conversation.',
    participantAddedDataSchema,
    { conversationId: 'conv_1', participantId: 'mem_2', addedBy: 'mem_1' },
  ),
  event(
    ConversationEventType.ParticipantRemoved,
    'participation',
    'Someone was removed from a conversation.',
    participantRemovedDataSchema,
    { conversationId: 'conv_1', participantId: 'mem_2', removedBy: 'mem_1' },
  ),
  event(
    ConversationEventType.MessagePosted,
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
    agentTurnStartedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', assistantId: 'asst_1' },
  ),
  event(
    ComputerReportType.TurnCompleted,
    'conversation',
    'The bridge reported that a turn finished.',
    agentTurnCompletedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1' },
  ),
  event(
    ComputerReportType.TurnFailed,
    'conversation',
    'The bridge reported a failed turn, or close cleanup ended waiting work.',
    agentTurnFailedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', reason: 'model_error' },
  ),
  ...privateReportEvents,
  event(
    ComputerReportType.ReasoningSummarised,
    'conversation',
    'The bridge reported a reasoning summary for a turn.',
    agentReasoningSummarisedDataSchema,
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
    agentToolCallStartedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', callId: 'call_1',
      serverId: 'mcp_1', toolName: 'write' },
  ),
  event(
    ComputerReportType.ToolCallFinished,
    'conversation',
    'The bridge reported that a tool call finished, without its result or error text.',
    agentToolCallFinishedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', callId: 'call_1',
      serverId: 'mcp_1', toolName: 'write', status: 'completed', durationMs: 75 },
  ),
  event(
    FileEventType.Changed,
    'conversation',
    'The bridge reported a file the agent changed in its workspace.',
    agentFileChangedDataSchema,
    {
      conversationId: 'conv_1',
      turnId: 'turn_1',
      path: 'notes/summary.md',
      changeType: FileChangeType.Created,
    },
  ),
  event(
    ConversationEventType.Closed,
    'participation',
    'A conversation was closed; the computer should stop work on it.',
    conversationClosedDataSchema,
    { conversationId: 'conv_1', closedBy: 'mem_1' },
  ),

  event(ComputerReportType.NativeConsentRefused, 'conversation',
    'The bridge refused an unsupported native consent request without granting permission.',
    agentNativeConsentRefusedDataSchema, {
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
  event(ApprovalEventType.RetryRequested, 'approval', 'The requester authorised the unchanged request again.',
    approvalExpiredDataSchema, { approvalId: 'appr_1' }),
  event(
    ApprovalEventType.Requested,
    'approval',
    'The decision service refused a call in "Ask" mode and opened an approval.',
    toolApprovalRequestedDataSchema,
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
    ApprovalEventType.Decided,
    'approval',
    'A person approved or rejected a pending tool call.',
    approvalDecidedDataSchema,
    { approvalId: 'appr_1', decision: 'approved', decidedBy: 'mem_1' },
  ),
  event(
    ApprovalEventType.Expired,
    'approval',
    'An approval timed out before anyone decided it.',
    approvalExpiredDataSchema,
    { approvalId: 'appr_1' },
  ),
  event(ApprovalEventType.Cancelled, 'approval', 'The logical turn or reviewed binding closed, or takeover cancelled unused consent.',
    approvalCancelledDataSchema, { approvalId: 'appr_1', cancelReason: 'turn_ended' }),
  event(
    ApprovalEventType.Used,
    'approval',
    'A single-use approval was consumed by its matching retry.',
    approvalUsedDataSchema,
    { approvalId: 'appr_1', permitId: 'permit_1' },
  ),
  event(
    EffectEventType.Observed,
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
    EffectEventType.Uncertain,
    'effect',
    "An effect's outcome is unknown after a settle timeout or a lost computer.",
    effectUncertainDataSchema,
    { permitId: 'permit_1', computerId: 'computer_1', reason: 'settle_timeout' },
  ),
  event(
    EffectEventType.Resolved,
    'effect',
    'A person resolved an uncertain effect.',
    effectResolvedDataSchema,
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
    memoryConsolidatedDataSchema,
    { scopeId: 'scope_1', consolidationId: 'consolidation_1', memoryIds: ['memory_1', 'memory_2'] },
  ),
  event(
    'scope.promotion_requested',
    'scope',
    'Someone asked to promote memory from one scope to a wider one.',
    scopePromotionRequestedDataSchema,
    { scopeId: 'scope_1', targetScopeId: 'scope_team_1', requestedBy: 'mem_1' },
  ),
  event(
    'scope.promoted',
    'scope',
    'An approver promoted memory to a wider scope.',
    scopePromotedDataSchema,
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
    DelegationEventType.Started,
    'delegation',
    'The server recorded a native task binding; older computer pairs remain readable.',
    delegationStartedDataSchema,
    modernDelegationExample,
  ),
  event(
    DelegationEventType.Completed,
    'delegation',
    'A delegated task finished; cancellation stays separate from success and failure.',
    delegationCompletedDataSchema,
    { version: 1, delegationId: 'child', outcome: DelegationOutcome.Completed,
      terminalEvidence: { eventId: 'closed', position: 4 } },
  ),

  // Security
  event(
    'security.alert_raised',
    'security',
    'A reaction raised a security alert for admins to review.',
    securityAlertRaisedDataSchema,
    { alertId: 'alert_1', severity: 'high', reason: 'effect_without_permit' },
  ),
];
