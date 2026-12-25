/** @file Check a draft and the selected source before requesting a saved fact or preference. */
import type { MemorySaveCommand } from '@opencrane/protocol-memory-save/types';
import { commandInput as memorySaveCommand } from '@opencrane/protocol-memory-save';
import type {
  MemoryFact,
  MemoryScope as Scope,
  MemorySource as Source,
  MemorySourceReference,
} from '@opencrane/protocol-memory-reads/types';
import {
  MemoryFactKind, MemoryReadStatus, MemoryScopeKind,
} from '@opencrane/protocol-memory-reads/values';
import { sourceMatchesReference } from './requests/memory-panel-reads';

const encoder = new TextEncoder();
const memoryText = memorySaveCommand.shape.text;
const minimumFactBytes = 1;
const maximumFactBytes = 4_096;

/** Measure the draft for the byte counter and the length warning. */
export function storeBytes(text: string): number
{
  const encoded = encoder.encode(text);
  return encoded.byteLength;
}

/** Explain the first error in the order the member can fix it. */
export function storeValidation(
  text: string,
  kind: MemoryFact['kind'],
  scopeKind: Scope['scopeKind'] | undefined,
): string
{
  const checked = memoryText.safeParse(text);
  if (!checked.success)
  {
    const bytes = storeBytes(text);
    if (bytes < minimumFactBytes || bytes > maximumFactBytes)
      return 'Facts must be 1 to 4,096 UTF-8 bytes.';
    return 'Remove unsupported control characters and try again.';
  }
  if (kind === MemoryFactKind.Preference && scopeKind !== MemoryScopeKind.Person)
    return 'Preferences can only be saved in your memory.';
  return '';
}

/** Include the chosen source and the id needed to check the save later. */
export function storePayload(
  commandId: string,
  text: string,
  kind: MemoryFact['kind'],
  source: MemorySourceReference | undefined,
): MemorySaveCommand
{
  const sources = source ? [source] : [];
  return { commandId, text, kind, pinned: false, expiresAt: null, sources, dependsOn: [] };
}

/** Describe a source only while it matches a permitted reference. */
export function storeSourceLabel(
  selected: MemorySourceReference | undefined,
  sources: Source[],
): string
{
  if (!selected)
    return 'Your statement';
  const matches = sourceMatchesReference.bind(null, selected);
  const source = sources.find(matches);
  if (source?.status === MemoryReadStatus.Available && source.label)
    return source.label;
  return 'Available source';
}
