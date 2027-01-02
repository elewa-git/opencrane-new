/** @file Check the caller and the profile request before looking up a member or changing access. */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { expectedSequenceSchema } from '@opencrane/events-connections/identifiers';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

import { sameOrigin } from '../../members/guard.ts';
import { invalidBody } from '../integration-failure.ts';

/** Reject unrecognised query fields on individual profiles and changes. */
export const emptyQuery = z.strictObject({});

/** Identify the member's own profile without accepting a different owner. */
export const profileParameters = z.strictObject({
  serverId: recordIdSchema,
  profileId: recordIdSchema,
});

/** An administrator must specify whose profile they want to inspect or block. */
export const adminParameters = profileParameters.extend({ userId: recordIdSchema });

/** Limit both changes to four KiB and withhold Fastify's parser diagnostics. */
export const profilePostOptions = { bodyLimit: 4096, errorHandler: invalidBody };

/** Require the caller’s own reference and the revision they were shown. */
export const profileChange = z.strictObject({
  changeRef: recordIdSchema,
  expectedSequence: expectedSequenceSchema,
});

/** Reject a foreign organisation or silo before checking any profile fields. */
export function profileSession(request: FastifyRequest, reply: FastifyReply, config: AuthConfig,
  options: GroupOptions | undefined)
{
  reply.header('cache-control', 'no-store');
  const session = sessionFor(request, config, new Date());
  if (!session)
    return { refusal: 401 } as const;
  if (!isOrganisationSession(config, session))
    return { refusal: 403 } as const;
  const reading = request.method === 'GET' || request.method === 'HEAD';
  if (!reading && !sameOrigin(request, config))
    return { refusal: 403 } as const;
  if (!options)
    return { refusal: 503 } as const;
  if (options.silo !== options.binding.silo)
    return { refusal: 403 } as const;

  /** Delay the lookup until the route has rejected malformed input. */
  const memberId = async function findMember()
  {
    const id = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
    if (!id)
      throw new MemberAccessRefused('Active membership required');
    return id;
  };
  return { options, memberId };
}

/** Keep bad input separate from failures that occur while applying a validated command. */
export async function readProfileChange<Reference extends z.infer<typeof profileParameters>>(
  request: FastifyRequest, reply: FastifyReply, config: AuthConfig,
  options: GroupOptions | undefined, parameters: z.ZodType<Reference>,
)
{
  const caller = profileSession(request, reply, config, options);
  if ('refusal' in caller)
    return { refusal: caller.refusal };

  try
  {
    const reference = parameters.parse(request.params);
    emptyQuery.parse(request.query);
    const body = profileChange.parse(request.body);
    const memberId = await caller.memberId();
    return { options: caller.options, reference, body, memberId };
  }
  catch (error)
  {
    if (error instanceof MemberAccessRefused)
      return { refusal: 403 } as const;
    if (error instanceof z.ZodError)
      return { refusal: 400 } as const;
    return { refusal: 503 } as const;
  }
}

// Require the exact header value so a different representation cannot hide a request body.
const emptyContentLength = '0';

/** Reject payloads on profile reads even when Fastify leaves the body unparsed. */
export function hasGetBody(request: FastifyRequest)
{
  const length = request.headers['content-length'];
  return request.body !== undefined || request.headers['transfer-encoding'] !== undefined ||
    (length !== undefined && length !== emptyContentLength);
}
