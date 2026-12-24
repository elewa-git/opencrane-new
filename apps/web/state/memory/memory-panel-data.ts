/** @file Filter unreadable Memory collections and reject unsafe characters in a draft. */
import type { MemoryScope as Scope } from '@opencrane/protocol-memory-reads/types';

/** Allow tabs and line breaks while rejecting other control characters. */
export function hasRefusedMemoryControl(text: string): boolean {
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10) return true;
  }
  return false;
}

/** Keep inaccessible scopes out of the selector. */
export function canReadScope(scope: Scope): boolean {
  return scope.canRead;
}
