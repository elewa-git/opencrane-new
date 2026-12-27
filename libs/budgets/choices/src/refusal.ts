/** @file Explain which private budget requests can be corrected without exposing claims. */

import type { ServerResponse } from 'node:http';
import { z } from 'zod';

import { CommandAccessRefused } from '@opencrane/auth-tokens/command-capability';
import { BudgetChoiceRefusal } from '@opencrane/protocol-models-budgets/choices';

/** Report an unavailable payer or assistant without revealing which access check failed. */
export const spendingChoiceUnavailable = 'Spending choice unavailable';

/** Let an authorised administrator pick another payer when the original choice is unavailable. */
export class BudgetChoiceRefused extends Error
{}

/** Distinguish a stale spending choice from a command that has lost access. */
function budgetRefusal(error: Error)
{
  if (error instanceof BudgetChoiceRefused)
  {
    const body = {
      status: BudgetChoiceRefusal.Refused,
      reason: BudgetChoiceRefusal.PayerUnavailable,
    };
    return { statusCode: 422, body };
  }
  let statusCode = 503;
  if (error instanceof CommandAccessRefused)
  {
    statusCode = 403;
  }
  else if (error instanceof z.ZodError)
  {
    statusCode = 400;
  }
  return { statusCode, body: { status: BudgetChoiceRefusal.Refused } };
}

/** Send a refusal without exposing signed claims or internal validation errors. */
export function respondBudgetRefusal(response: ServerResponse, error: Error)
{
  const refusal = budgetRefusal(error);
  response.writeHead(refusal.statusCode);
  response.end(JSON.stringify(refusal.body));
}
