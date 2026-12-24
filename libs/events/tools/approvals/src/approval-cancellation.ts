/** @file Validate saved tool approval cancellations for replay and approval cards. */
import { z } from 'zod';

/** Accept a recorded reason when a turn ended or the approved conditions changed. */
export const approvalCancelReasonSchema = z.enum([
  'turn_ended', 'turn_stopped', 'new_message', 'new_turn', 'conversation_closed',
  'unpublished', 'connection_changed', 'policy_changed', 'grant_revoked',
  'schema_changed', 'profile_changed', 'takeover',
]);
/** Keep cancellations written before the writer recorded a reason readable. */
export const approvalCancelledDataSchema = z.strictObject({
  approvalId: z.string().min(1), cancelReason: approvalCancelReasonSchema.optional(),
});
