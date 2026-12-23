import type { MemoryScope as Scope } from '@opencrane/protocol';

export type {
  MemoryFact as Fact,
  MemoryPageFact as PageFact,
  MemoryScope as Scope,
  MemorySource as Source,
} from '@opencrane/protocol';

type RecordValue = Record<string, unknown>;

/** Check for an object before inspecting a memory reply. */
export function isObject(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null;
}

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
