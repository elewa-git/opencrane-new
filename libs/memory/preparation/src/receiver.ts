/** @file Accept saved night references at Agent Gateway and keep the receipt private. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { readBody } from '@opencrane/models-decision-request';
import { createLogger } from '@opencrane/observability';

import type { PrepareNight } from './preparation.types.ts';
import { PreparationOutcome, preparationPath, preparationRequest } from './request.ts';

const logger = createLogger('memory-preparation');
const acknowledged = 200;
const unavailable = 503;
const missingRoute = 404;
/** Describe a thrown value without exposing request data in the log. */
const preparationFailure = 'PreparationFailure';

/** Keep this listener separate from model calls, tool calls and permission checks. */
export function preparationReceiver(prepare: PrepareNight)
{
  /** Acknowledge a known result and leave uncertain work on the dispatcher's retry queue. */
  async function receive(request: IncomingMessage, response: ServerResponse): Promise<void>
  {
    if (request.url !== preparationPath || request.method !== 'POST')
    {
      response.writeHead(missingRoute);
      response.end();
      return;
    }

    let status = unavailable;
    try
    {
      const text = await readBody(request);
      const input = preparationRequest.parse(JSON.parse(text));
      const receipt = await prepare(input.scopeId, input.nightId);
      if (receipt.outcome !== PreparationOutcome.Unconfirmed)
        status = acknowledged;
    }
    catch (cause)
    {
      const errorName = cause instanceof Error ? cause.name : preparationFailure;
      logger.warn({ errorName }, 'Could not confirm nightly Memory preparation');
    }
    response.writeHead(status);
    response.end('{}');
  }

  return receive;
}
