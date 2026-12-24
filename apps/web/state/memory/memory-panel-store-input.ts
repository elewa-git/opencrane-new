/** @file Check a draft and the selected source before requesting a saved fact or preference. */
import type { MemorySaveCommand } from '@opencrane/protocol';
import type {
  MemoryFact,
  MemoryScope as Scope,
  MemorySource as Source,
  MemorySourceReference,
} from '@opencrane/protocol-memory-reads/types';
import {
  MemoryFactKind, MemoryReadStatus, MemoryScopeKind,
} from '@opencrane/protocol-memory-reads/values';
import { hasRefusedMemoryControl } from './memory-panel-data';
import { sourceMatchesReference } from './requests/memory-panel-reads';

/** Measure the request in UTF-8 bytes to match the server limit. */
export function storeBytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Refuse invalid text and keep preferences in personal memory. */
export function storeValidation(text: string, kind: MemoryFact['kind'],
  scopeKind: Scope['scopeKind'] | undefined): string {
  const bytes = storeBytes(text);
  if (bytes < 1 || bytes > 4096) return 'Facts must be 1 to 4,096 UTF-8 bytes.';
  const encodedText = new TextEncoder().encode(text);
  const decodedText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(encodedText);
  if (hasRefusedMemoryControl(text) || decodedText !== text) {
    return 'Remove unsupported control characters and try again.';
  }
  if (kind === MemoryFactKind.Preference && scopeKind !== MemoryScopeKind.Person) {
    return 'Preferences can only be saved in your memory.';
  }
  return '';
}

/** Include the chosen source and the id needed to check the save later. */
export function storePayload(commandId: string, text: string, kind: MemoryFact['kind'],
  source: MemorySourceReference | undefined): MemorySaveCommand {
  const sources = source ? [source] : [];
  return { commandId, text, kind, pinned: false, expiresAt: null, sources, dependsOn: [] };
}

/** Describe a source only while it matches a permitted reference. */
export function storeSourceLabel(selected: MemorySourceReference | undefined,
  sources: Source[]): string {
  if (!selected) return 'Your statement';
  const source = sources.find(sourceMatchesReference.bind(null, selected));
  if (source?.status === MemoryReadStatus.Available && source.label)
    return source.label;
  return 'Available source';
}
