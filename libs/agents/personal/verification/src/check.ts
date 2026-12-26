/** @file Ask the authorised Gateway to verify a personal account using its reviewed tool. */

import { connectionSubjectSchema } from '@opencrane/events-connections/accounts';
import { toolNameSchema } from '@opencrane/protocol-tools-requests/name';

import type { IdentityGateway, IdentityRequest } from './check.types.ts';

/**
 * Ask once for the identifier of the connected account. Gateway must first authorise the
 * reviewed tool and must verify the reply against its request and the private credential.
 * Refuse malformed names or subjects and leave a failed attempt with the caller.
 */
export async function requestIdentity(toolName: string, gateway: IdentityGateway): Promise<string>
{
  const name = toolNameSchema.safeParse(toolName);
  if (!name.success)
    throw new Error('Invalid identity tool name');

  const emptyArguments: Record<string, never> = {};
  const request: IdentityRequest = { name: name.data, arguments: Object.freeze(emptyArguments) };
  const subject = await gateway(Object.freeze(request));
  const verified = connectionSubjectSchema.safeParse(subject);
  if (!verified.success)
    throw new Error('Invalid account identifier');
  return verified.data;
}
