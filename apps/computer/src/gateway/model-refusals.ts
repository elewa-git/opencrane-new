/** @file Remember model access refusals without saving the upstream error body. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream';

import { z } from 'zod';

import { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';

const maximumRefusalBytes = 4096;
const refusal = z.object({ reason: z.literal(BridgeFailure.Access) });
const parseFailure = {
  Syntax: 'SyntaxError',
  Other: 'UnknownError',
} as const;
const parseOperationName = 'computer.model_refusal.parse';
const warning = 'warn';

/** Check the gateway marker after the caller verifies the status for its kind of request. */
export function hasGatewayRefusalMarker(upstream: IncomingMessage)
{
  return upstream.headers[DecisionRefusal.DecisionHeader] === DecisionRefusal.Marker;
}

/** Recognise the fixed model access reason in a bounded response. */
function isModelAccessRefusal(bytes: Buffer)
{
  try {
    const parsed = refusal.safeParse(JSON.parse(bytes.toString('utf8')));
    return parsed.success;
  } catch (error) {
    // Keep the parse cause type without logging messages that may contain private response text.
    const name = error instanceof SyntaxError ? parseFailure.Syntax : parseFailure.Other;
    const entry = { level: warning, operation: parseOperationName, err: { name } };
    process.stderr.write(`${JSON.stringify(entry)}\n`);
    return false;
  }
}

/** Complete the response pipeline after both streams settle. */
function forwarded()
{
  // Let pipeline pass connection errors to both streams; no request is repeated.
  return undefined;
}

/** Keep refusal status separate for each active turn. */
export function modelRefusals()
{
  const refusedTurns = new Set<string>();

  /** Stream the model response and observe the approved refusal code. */
  function forward(turnId: string, response: ServerResponse, upstream: IncomingMessage)
  {
    if (upstream.statusCode === 403 && hasGatewayRefusalMarker(upstream)) {
      const chunks: Buffer[] = [];
      let size = 0;
      /** Collect only the bytes needed to recognise a bounded refusal. */
      function capture(chunk: Buffer | string)
      {
        if (!Buffer.isBuffer(chunk) || size > maximumRefusalBytes) {
          return;
        }
        size += chunk.length;
        if (size > maximumRefusalBytes) {
          chunks.length = 0;
          return;
        }
        chunks.push(chunk);
      }
      /** Save the refusal before Codex receives the end of the stream. */
      function remember()
      {
        if (size > maximumRefusalBytes) {
          return;
        }
        const bytes = Buffer.concat(chunks);
        if (isModelAccessRefusal(bytes)) {
          refusedTurns.add(turnId);
        }
      }
      // Read the fixed reason before Codex receives the end of the refused response.
      upstream.on('data', capture);
      upstream.once('end', remember);
    }
    response.writeHead(upstream.statusCode ?? 502, upstream.headers);
    // Destroy the upstream on client disconnect, stopping model spend.
    pipeline(upstream, response, forwarded);
  }

  /** Return the safe reason for a previously refused turn. */
  function reason(turnId: string): typeof BridgeFailure.Access | undefined
  {
    if (refusedTurns.has(turnId)) {
      return BridgeFailure.Access;
    }
    return undefined;
  }

  /** Discard refusal state when the turn ends. */
  function drop(turnId: string)
  {
    refusedTurns.delete(turnId);
  }

  return { forward, reason, drop };
}
