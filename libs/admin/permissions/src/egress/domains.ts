/** @file Read and update the websites assistants may visit for this installation. */

import type { FastifyRequest, FastifyReply } from 'fastify';

import type { PermissionOperation } from '@opencrane/admin-requests/operations';
import { readDomains, setApprovedDomains, setDomains } from '@opencrane/computers-destinations';
import type { EgressOptions } from '@opencrane/computers-destinations/types';
import { egressDomainsCommandSchema } from '@opencrane/protocol-computers-destinations';
import type {
  CheckWebsitePermission,
} from '@opencrane/protocol-computers-destinations/approval.types';

/** Pass the authenticated member to Destinations before returning any settings. */
export async function getDomains(_request: FastifyRequest, reply: FastifyReply,
  options: EgressOptions, memberId: string)
{
  return reply.send(await readDomains(options, memberId));
}

/** Validate the list after the route checks the session, silo and browser origin. */
export async function saveDomains(request: FastifyRequest, reply: FastifyReply,
  options: EgressOptions, memberId: string)
{
  const command = egressDomainsCommandSchema.parse(request.body);
  const saved = await setDomains(options, memberId, command);
  return reply.send(saved);
}

/** Use only the supplied Gateway permission operation for a checked website change. */
export function approvedWebsiteWrite(check: CheckWebsitePermission): PermissionOperation
{
  /** Pass the session member and validated command through the same destination checks. */
  async function save(
    request: FastifyRequest, reply: FastifyReply, options: EgressOptions, memberId: string,
  )
  {
    const command = egressDomainsCommandSchema.parse(request.body);
    const saved = await setApprovedDomains(options, memberId, command, check);
    return reply.send(saved);
  }

  return save;
}
