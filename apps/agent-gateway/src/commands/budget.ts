/** @file Forward a signed spending change exactly once to the role holding the Budget lease. */

import type { IncomingMessage, ServerResponse } from 'node:http';

import { CommandAccessRefused } from '@opencrane/auth-tokens/command-capability';
import { respondBudgetRefusal } from '@opencrane/budgets-choices/refusal';
import {
  BudgetCommandIdentity, budgetCommandTls, checkBudgetWriter,
} from '@opencrane/budgets-commands/transport';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import { readSignedBytes } from '@opencrane/models-decision-request';
import type { SignedCommandHandler } from '@opencrane/models/decision-operations.types';
import { createLogger } from '@opencrane/observability';
import { budgetCommandPath } from '@opencrane/protocol-models-budgets';

import { budgetRequest } from './budget-request.ts';

const logger = createLogger('gateway-budget-commands');
const responseCodes = new Set([200, 400, 403, 409, 422, 503]);
const unavailable = 'Budget command unavailable';

/** Supply only the original bearer header and checked JSON bytes to the independent writer. */
export function budgetClient(
  port: number, credentials: BudgetCommandCredentials, namespace?: string,
): SignedCommandHandler
{
  const send = budgetRequest(port, namespace, unavailable);
  const tls = budgetCommandTls(credentials, BudgetCommandIdentity.Gateway);
  const connection = { ...tls, checkServerIdentity: checkBudgetWriter };

  /** Never retry an uncertain write locally. Server validates the receipt against the command. */
  async function forward(incoming: IncomingMessage, response: ServerResponse)
  {
    try {
      const body = await readSignedBytes(incoming);
      const authorization = incoming.headers.authorization;
      if (!authorization) {
        const refusal = new CommandAccessRefused(unavailable);
        respondBudgetRefusal(response, refusal);
        return;
      }
      const submission = { path: budgetCommandPath, body, authorization } as const;
      const reply = await send(connection, submission);
      const status = reply.statusCode;
      if (!status || !responseCodes.has(status)) {
        reply.destroy();
        throw new Error(unavailable);
      }
      const result = await readSignedBytes(reply);
      response.writeHead(status);
      response.end(result);
    } catch (cause) {
      const errorName = cause instanceof Error ? cause.name : Error.name;
      const details = { errorName };
      logger.warn(details, unavailable);
      const failure = new Error(unavailable, { cause });
      respondBudgetRefusal(response, failure);
    }
  }

  return forward;
}
