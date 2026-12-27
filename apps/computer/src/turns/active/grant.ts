/** @file Read the model and context supplied when Server grants a Computer turn. */

import { z } from 'zod';
import { memoryContextUnavailable } from '@opencrane/events-memory-recall/server';
import { messageJsonSchema } from '@opencrane/protocol-json';
import type { Grant } from './runner.types.ts';

const modelName = z.string();
const approvedModel = modelName.regex(/^[\w.-]{1,200}$/u);
const initialText = z.string();
const grantField = { Model: 'model', InitialInput: 'initialInput' } as const;
const grantFields = z.object({
  [grantField.Model]: approvedModel.optional(),
  context: messageJsonSchema.optional(),
  [grantField.InitialInput]: initialText.optional(),
});

/** Settle a waiting turn with a checked grant or an error. Never replace the verified token. */
export function readAcknowledgedGrant<Reply extends object>(
  value: Reply,
  token: string,
  expiresAt: number,
): Grant | Error
{
  const fields = grantFields.safeParse(value);
  if (!fields.success)
  {
    const field = fields.error.issues[0]?.path[0];
    const details = { cause: fields.error };
    if (field === grantField.Model)
      return new Error('Invalid turn model', details);
    if (field === grantField.InitialInput)
      return new Error(memoryContextUnavailable, details);

    return new Error('Invalid private context', details);
  }

  const { context, model, initialInput } = fields.data;
  if (context === null || Array.isArray(context))
    return new Error('Invalid private context');
  if (context !== undefined && typeof context !== 'object')
    return new Error('Invalid private context');

  return { token, expiresAt, context, model, initialInput };
}
