/** @file Keep diagnostic details with Server when a provider sign-in cannot be confirmed. */
import { z } from 'zod';

import { PersonalOAuthOutcome } from '@opencrane/protocol/personal-connections';

type Unconfirmed = {
  status: typeof PersonalOAuthOutcome.Unconfirmed;
  readonly cause?: Error;
};

/** Keep a rejected value available to the handler even when a provider threw a response body. */
function privateRejection(context: z.core.$ZodCatchCtx): Error
{
  const message = 'The sign-in provider did not return an error object';
  if (typeof context.value === 'string' || typeof context.value === 'object')
  {
    const details = { cause: context.value };
    return new Error(message, details);
  }
  // Keep the failed validation when the rejection is neither a body nor text.
  const validation = { cause: context };
  return new Error(message, validation);
}

/** Allow a handler to inspect the error without copying it into JSON or a spread. */
function unconfirmedReply(cause: Error): Unconfirmed
{
  const result: Unconfirmed = { status: PersonalOAuthOutcome.Unconfirmed };
  const diagnostic = { value: cause, enumerable: false };
  Object.defineProperty(result, 'cause', diagnostic);
  return result;
}

const exception = z.instanceof(Error);
const privateCause = exception.catch(privateRejection);

/** Convert a failed start, callback, exchange or save into the same private result. */
export const oauthFailureSchema = privateCause.transform(unconfirmedReply);
