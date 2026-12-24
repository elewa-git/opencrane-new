/** @file Remember model access refusals without saving the upstream error body. */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream';

const MAX_REFUSAL_BYTES = 4096;

/** Recognise the fixed model access reason in a bounded response. */
function isModelAccessRefusal(bytes: Buffer) {
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    // Keep the parse cause type without logging messages that may contain private response text.
    const name = error instanceof SyntaxError ? 'SyntaxError' : 'UnknownError';
    const entry = { level: 'warn', operation: 'computer.model_refusal.parse', err: { name } };
    process.stderr.write(`${JSON.stringify(entry)}\n`);
    return false;
  }
  return value !== null && typeof value === 'object' && 'reason' in value
    && value.reason === 'model_access_refused';
}

/** Complete the response pipeline after both streams settle. */
function forwarded() {
  // Let pipeline pass connection errors to both streams; no request is repeated.
  return undefined;
}

/** Keep refusal status separate for each active turn. */
export function modelRefusals() {
  const refusedTurns = new Set<string>();

  /** Stream the model response and observe the approved refusal code. */
  function forward(turnId: string, response: ServerResponse, upstream: IncomingMessage) {
    if (upstream.statusCode === 403 && upstream.headers['x-opencrane-decision'] === 'refused') {
      const chunks: Buffer[] = [];
      let size = 0;
      /** Collect only the bytes needed to recognise a bounded refusal. */
      function capture(chunk: unknown) {
        if (!Buffer.isBuffer(chunk) || size > MAX_REFUSAL_BYTES) {
          return;
        }
        size += chunk.length;
        if (size > MAX_REFUSAL_BYTES) {
          chunks.length = 0;
          return;
        }
        chunks.push(chunk);
      }
      /** Save the refusal before Codex receives the end of the stream. */
      function remember() {
        if (size > MAX_REFUSAL_BYTES) {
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
  function reason(turnId: string): 'model_access_refused' | undefined {
    if (refusedTurns.has(turnId)) {
      return 'model_access_refused';
    }
    return undefined;
  }

  /** Discard refusal state when the turn ends. */
  function drop(turnId: string) {
    refusedTurns.delete(turnId);
  }

  return { forward, reason, drop };
}
