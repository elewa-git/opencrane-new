/** @file Keep private Memory refusals and service outages consistent across Server routes. */
import { z } from 'zod';

import { MemoryRefused } from '@opencrane/memory';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { PayingGroupRefused } from '@opencrane/people-access/paying-group';
import { MemoryReadReason, MemoryReadStatus } from '@opencrane/protocol-memory-reads/values';

// A constructed ZodError does not inherit from Error. Both forms identify invalid input.
const failure = z.union([z.instanceof(Error), z.instanceof(z.ZodError), z.undefined()]);

/** Keep recognised errors intact and treat other rejected values as unavailable. */
export const memoryFailureSchema = failure.catch(undefined);

/** Hide whether a private scope exists when the requester has lost access. */
export function isMemoryDenial(error: Error | undefined): boolean
{
  return error instanceof MemoryRefused ||
    error instanceof MemberAccessRefused ||
    error instanceof PayingGroupRefused;
}

/** Keep a denied request indistinguishable from one for a missing private scope. */
export function refusedMemory()
{
  return { status: MemoryReadStatus.Refused } as const;
}

/** Report missing infrastructure without revealing which private store is unavailable. */
export function unavailableMemory()
{
  return {
    status: MemoryReadStatus.Unavailable, reason: MemoryReadReason.MemoryUnavailable,
  } as const;
}

/** Keep a service outage distinct from missing access, a stale revision and invalid input. */
export function memoryHttpFailure(error: Error | undefined)
{
  const refused = refusedMemory();
  if (isMemoryDenial(error))
    return { statusCode: 404, body: refused } as const;

  if (error instanceof MemoryConflict)
    return { statusCode: 409, body: refused } as const;

  if (error instanceof z.ZodError)
    return { statusCode: 422, body: refused } as const;

  const unavailable = unavailableMemory();
  return { statusCode: 503, body: unavailable } as const;
}
