import { z } from 'zod';

import { MemoryRefused } from '@opencrane/memory';
import { MemoryConflict } from '@opencrane/memory-history';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { PayingGroupRefused } from '@opencrane/people/paying-group';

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

/** Keep a service outage distinct from missing access, a stale revision and invalid input. */
export function memoryHttpFailure(error: Error | undefined)
{
  const refused = { status: 'refused' } as const;
  if (isMemoryDenial(error))
    return { statusCode: 404, body: refused } as const;

  if (error instanceof MemoryConflict)
    return { statusCode: 409, body: refused } as const;

  if (error instanceof z.ZodError)
    return { statusCode: 422, body: refused } as const;

  const unavailable = { status: 'unavailable', reason: 'memory_unavailable' } as const;
  return { statusCode: 503, body: unavailable } as const;
}
