import {
  modelAccessCommandSchema, modelAccessResponseSchema, type modelAccessWriteReplySchema,
} from '@opencrane/protocol';
import { z } from 'zod';

/** A failed read or malformed reply still needs its original status code for recovery. */
export type AccessReply<T> = { code: number; data: T | undefined };

/** Accept a complete grant receipt or just the status and optional reason. */
export type AccessWriteReply = z.infer<typeof modelAccessWriteReplySchema>;

/** Keep the save tied to one recipient and the grant list the editor displayed. */
export type Command = z.infer<typeof modelAccessCommandSchema>;
/** Choose between people, groups and assistants. */
export type Kind = Command['granteeKind'];
/** Select one recipient before assigning a command reference. */
export type Edit = Pick<Command, 'action' | 'granteeKind' | 'granteeId'>;
/** Show names in the current editor without saving them to session storage. */
export type Grantee = Edit & { displayName: string; memberCount?: number | undefined };
/** Report a single change to the setup summary for this model. */
export type AccessOutcome = { modelId: string; commandId: string; operation: Edit['action'];
  grantee: Grantee; phase: Phase };
/** Keep a lost reply distinct from a known refusal or a confirmed change. */
export type Phase = 'ready' | 'loading' | 'applying' | 'saved' | 'conflict' | 'unavailable'
  | 'unknown' | 'access' | 'failed' | 'no_effect';

/** Recover only a model, command reference and intended operation after reload. */
export const recoverySchema = z.object({
  modelId: modelAccessResponseSchema.shape.modelId,
  commandId: modelAccessCommandSchema.shape.commandId,
  operation: z.enum(['grant', 'revoke']),
}).strict();

/** Follow a saved reference without restoring the original request body. */
export type Recovery = z.infer<typeof recoverySchema>;
/** Keep the body for this visit only when the original submission is available. */
export type Pending = Recovery & { body?: Command; phase: 'applying' | 'unknown' | 'unavailable' };
