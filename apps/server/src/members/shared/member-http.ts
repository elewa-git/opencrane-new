/** @file Apply the shared HTTP limits and failure replies for member reads and commands. */

import type { FastifyReply } from 'fastify';

import { MemberChangeResult, MemberProgress } from '@opencrane/protocol-people-members';

/** Accept up to one KiB of JSON for an invitation, role change or removal. */
export const memberBodyLimitBytes = 1024;

/** Refuse a request and include a reason only if the route can safely disclose it. */
export function memberRefused(reply: FastifyReply, code: number, reason?: string)
{
  const status = MemberChangeResult.Refused;
  const response = reason === undefined ? { status } : { status, reason };
  reply.code(code);
  return reply.send(response);
}

/** Tell the browser when Server could not confirm the outcome of a member request. */
export function memberUnavailable(reply: FastifyReply)
{
  const response = { status: MemberProgress.Unavailable };
  reply.code(503);
  return reply.send(response);
}
