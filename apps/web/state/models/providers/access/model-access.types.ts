/** @file Describe how a model grant moves from recipient selection to confirmation. */

import {
  modelAccessCommandSchema, modelAccessResponseSchema,
  type modelAccessWriteReplySchema,
} from '@opencrane/protocol-models-access';
import { z } from 'zod';
import { GrantRefusal } from '../../../access/grant.types';

/** Accept a complete grant receipt or just the status and optional reason. */
export type AccessWriteReply = z.infer<typeof modelAccessWriteReplySchema>;

/** Keep the save tied to one recipient and the grant list the editor displayed. */
export type Command = z.infer<typeof modelAccessCommandSchema>;
/** Choose between people, groups and assistants. */
export type Kind = Command['granteeKind'];
/** Select one recipient before assigning a command reference. */
export type Edit = {
  /** Specify whether to grant or remove access. */
  action: Command['action'];
  /** Identify a person, group or assistant as the recipient. */
  granteeKind: Kind;
  /** Select one recipient within that category. */
  granteeId: Command['granteeId'];
};
/** Show names in the current editor without saving them to session storage. */
export type Grantee = Edit & {
  /** Show the name the admin reviewed without saving it in the browser. */
  displayName: string;
  /** Show how many people a group change may affect when the count is available. */
  memberCount?: number | undefined;
};
/** Report a single change to the setup summary for this model. */
export type AccessOutcome = {
  /** Match the change to its model in the setup summary. */
  modelId: string;
  /** Identify the command to check again if confirmation takes time. */
  commandId: string;
  /** Distinguish an access grant from a removal. */
  operation: Edit['action'];
  /** Describe the recipient whose permissions are changing. */
  grantee: Grantee;
  /** Report whether this change still needs confirmation. */
  phase: AccessPhase;
};

/** Decide whether each editor can save, retry or check the original command. */
export const AccessPhase = {
  /** The admin can choose a person, group or assistant. */
  Ready: 'ready',
  /** Wait for the model’s grant list before offering edits. */
  Loading: 'loading',
  /** Wait for the saved grant and both permission checks. */
  Applying: 'applying',
  /** The fresh grant list includes this change. */
  Saved: 'saved',
  /** Ask for a fresh review before making another change. */
  Conflict: 'conflict',
  /** Offer the identical request again only after a confirmed refusal. */
  Unavailable: GrantRefusal.Unavailable,
  /** Use the original reference to check a lost or incomplete reply. */
  Uncertain: 'unknown',
  /** Clear protected details and every saved model reference. */
  AccessLost: 'access',
  /** Allow the current grant list to be loaded again. */
  Failed: 'failed',
  /** The requested removal did not change access. */
  NoEffect: GrantRefusal.NoEffect,
} as const;

/** Report the result for one recipient independently of other models in setup. */
export type AccessPhase = typeof AccessPhase[keyof typeof AccessPhase];

const recoveryFields = z.object({
  modelId: modelAccessResponseSchema.shape.modelId,
  commandId: modelAccessCommandSchema.shape.commandId,
  operation: modelAccessCommandSchema.shape.action,
});

/** Recover only a model, command reference and intended operation after reload. */
export const recoverySchema = recoveryFields.strict();

/** Follow a saved reference without restoring the original request body. */
export type Recovery = z.infer<typeof recoverySchema>;
/** Keep the body for this visit only when the original submission is available. */
export type Pending = Recovery & {
  /** Keep the original command when the admin can safely try it again. */
  body?: Command;
  /** Pick the next check from the result of the previous attempt. */
  phase: typeof AccessPhase.Applying | typeof AccessPhase.Uncertain | typeof AccessPhase.Unavailable;
};
