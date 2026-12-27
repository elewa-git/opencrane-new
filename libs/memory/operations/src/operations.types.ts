/** @file Share the reasons that Memory may report without revealing private facts. */

import { memoryContextUnavailable } from '@opencrane/events-memory-recall/server';

/** Only these fixed reasons can appear in a Memory refusal log. */
export const RefusalReason = {
  /** The short check ran out of time before access was confirmed. */
  AccessCheckExpired: 'access_check_expired',
  /** A grant or membership changed during the permission check. */
  AccessChanged: 'access_changed',
  /** Current permissions could not be checked. */
  AccessUnavailable: 'access_unavailable',
  /** The deadline passed before the tool call was ready. */
  PreparationExpired: 'preparation_expired',
  /** The request did not match the active turn. */
  TurnMismatch: 'turn_mismatch',
  /** The signed thread was different from the one in the request. */
  ThreadMismatch: 'thread_mismatch',
  /** The original turn ended before the caller used its permission. */
  TurnEnded: 'turn_ended',
  /** A pending Computer command prevents a new delivery. */
  ComputerControlPending: 'computer_control_pending',
  /** The current tool policy does not allow this operation. */
  ToolPolicyRefused: 'tool_policy_refused',
  /** The reviewed tool configuration does not permit this request. */
  ToolConfigurationRefused: 'tool_configuration_refused',
  /** The service could not confirm the saved Memory context. */
  MemoryContextUnavailable: memoryContextUnavailable,
  /** The tool server could not verify the calling context. */
  McpContextUnavailable: 'mcp_context_unavailable',
  /** The cause does not match a reason safe to log. */
  UnexpectedError: 'unexpected_error',
  /** The initial delivery lacks a required service or setting. */
  DependenciesUnavailable: 'dependencies_unavailable',
  /** The caller tried to start the same input twice. */
  StartReplayed: 'start_replayed',
  /** The initial input belongs to a different Computer. */
  ComputerMismatch: 'computer_mismatch',
  /** The caller stopped waiting for an event read. */
  EventReadExpired: 'event_read_expired',
  /** The permissions service has yet to apply a saved change. */
  PermissionsPending: 'permissions_pending',
  /** The current permissions deny access. */
  AccessRefused: 'access_refused',
  /** The Memory read tables cannot answer the request. */
  ProjectionUnavailable: 'projection_unavailable',
  /** The saved facts changed while the caller was preparing them. */
  MemoryChanged: 'memory_changed',
  /** A dependency missed its deadline. */
  OperationTimedOut: 'operation_timed_out',
  /** The recorded load is missing from the current turn. */
  ReleaseContextMissing: 'release_context_missing',
  /** Access changed during the final check before delivery. */
  ReleaseAccessChanged: 'release_access_changed',
  /** The final permission check took too long. */
  ReleaseAccessExpired: 'release_access_expired',
  /** A supporting revision is no longer valid for delivery. */
  ReleaseReferenceChanged: 'release_reference_changed',
  /** The recipient could not accept the private input. */
  ConsumerRefused: 'consumer_refused',
  /** The encoded input exceeds the Computer message limit. */
  FrameTooLarge: 'frame_too_large',
  /** The service cannot reach the live Recall recipient. */
  RecallBridgeUnavailable: 'recall_bridge_unavailable',
  /** The prepared input no longer matches the request. */
  InputChanged: 'input_changed',
  /** A required preparation is missing or failed its checks. */
  PreparationRefused: 'preparation_refused',
  /** The chosen destination changed before the call could run. */
  BackendChanged: 'backend_changed',
  /** The one-time request is no longer available. */
  ContextReused: 'context_reused',
  /** The signed context does not match this operation. */
  ContextRefused: 'context_refused',
  /** The signed context is past its expiry time. */
  ContextExpired: 'context_expired',
  /** The caller could not load the required saved events. */
  HistoryUnavailable: 'history_unavailable',
  /** The caller cannot establish what the assistant received. */
  EvidenceUnavailable: 'evidence_unavailable',
  /** The service cannot confirm a supporting fact. */
  ReferenceUnavailable: 'reference_unavailable',
  /** A saved receipt already records this tool call. */
  CallRepeated: 'call_repeated',
  /** The saved turn context changed before use. */
  ContextChanged: 'context_changed',
  /** The saved grants do not allow the requested operation. */
  RecordedGrantRefused: 'recorded_grant_refused',
  /** The saved records disagree about this delivery. */
  EvidenceConflict: 'evidence_conflict',
} as const;

/** Include only these safe codes when reporting a failed Memory operation. */
export type RefusalReason = typeof RefusalReason[keyof typeof RefusalReason];
