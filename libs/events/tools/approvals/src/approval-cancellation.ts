/** @file Validate saved tool approval cancellations for replay and approval cards. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

/** Name the recorded change that made the original tool approval unusable. */
export const ApprovalCancelReason = {
  /** The original turn finished. */
  TurnEnded: 'turn_ended',
  /** A stop request ended work on the turn. */
  TurnStopped: 'turn_stopped',
  /** Another message arrived in the conversation. */
  NewMessage: 'new_message',
  /** A later turn replaced the one that requested approval. */
  NewTurn: 'new_turn',
  /** The conversation closed while approval was pending. */
  ConversationClosed: 'conversation_closed',
  /** The tool was withdrawn from use. */
  Unpublished: 'unpublished',
  /** The connection no longer matches the reviewed one. */
  ConnectionChanged: 'connection_changed',
  /** The rules for using the tool changed. */
  PolicyChanged: 'policy_changed',
  /** The requester or assistant lost a tool grant. */
  GrantRevoked: 'grant_revoked',
  /** The tool now expects different input. */
  SchemaChanged: 'schema_changed',
  /** The account profile changed after the review. */
  ProfileChanged: 'profile_changed',
  /** A person took control of the Computer for this turn. */
  Takeover: 'takeover',
} as const;

/** Check the optional reason on both saved records and approval cards. */
export const approvalCancelReasonSchema = z.enum(ApprovalCancelReason);

/** Read a saved cancellation even when the writer omitted its reason. */
export const approvalCancelledDataSchema = z.strictObject({
  approvalId: id,
  cancelReason: approvalCancelReasonSchema.optional(),
});
