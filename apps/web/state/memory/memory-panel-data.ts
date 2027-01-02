/** @file Limit the Memory selector to the collections the member may read. */
import type { MemoryScope as Scope } from '@opencrane/protocol-memory-reads/types';

/** Keep inaccessible scopes out of the selector. */
export function canReadScope(scope: Scope): boolean
{
  return scope.canRead;
}
