/** @file Give callers the same refusal when a restored installation cannot accept a change. */

import type { FastifyReply } from 'fastify';

const unavailable = 'unavailable';
const restoredReadOnly = 'restore_read_only';
const refusal = { status: unavailable, reason: restoredReadOnly } as const;

/** End the request before a handler can record an event or contact an outside service. */
export function refuseRestoredWrite(reply: FastifyReply): FastifyReply
{
  reply.code(503);
  return reply.send(refusal);
}
