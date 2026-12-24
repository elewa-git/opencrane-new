/** @file Describe the recipients, commands and receipts shared by model and tool access. */

import {
  modelAccessCommandSchema, modelAccessGrantSchema, modelAccessReceiptSchema,
} from '@opencrane/protocol-models-access';

/** Distinguish an assistant’s own grant from the member’s or the group’s. */
export const GranteeKind = modelAccessGrantSchema.shape.granteeKind.enum;

/** Count only current grants when showing the audience of a model. */
export const GrantState = modelAccessGrantSchema.shape.state.enum;

/** Use the action names accepted by the grant command. */
export const GrantAction = modelAccessCommandSchema.shape.action.enum;

/** Check the saved event against the requested grant or removal. */
export const GrantOperation = {
  /** The person, group or assistant gained access. */
  Given: modelAccessReceiptSchema.shape.operation.enum['grant.given'],
  /** A previous grant was revoked. */
  Revoked: modelAccessReceiptSchema.shape.operation.enum['grant.revoked'],
} as const;

/** Recognise only the two responses that can safely end or repeat a submission. */
export const GrantRefusal = {
  /** The server could confirm that nothing was removed. */
  NoEffect: 'no_effect',
  /** The server could confirm that the write was unavailable. */
  Unavailable: 'unavailable',
} as const;

/** A failed read or malformed reply still needs its original status code for recovery. */
export type AccessReply<T> = {
  /** Preserve the HTTP status even if the body could not be read. */
  code: number;
  /** Supply a reply only when it passed the requested check. */
  data: T | undefined;
};
