import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requiredExecutionMode } from '@opencrane/computers-lifecycle/turns';
import { mayOfferTurnTools } from '@opencrane/conversations/tool-delivery';
import {
  assistantTurnIdentity,
} from '@opencrane/agents-personal-onboarding/persona/approved-persona';

let directory: string;

function prepareKeys() {
  directory = mkdtempSync(join(tmpdir(), 'package-memory-'));
  vi.stubEnv('MEMORY_KEY_DIRECTORY', directory);
  writeFileSync(join(directory, 'fact-key'), Buffer.alloc(32), { mode: 0o600 });
}

function clearKeys() {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
}

beforeEach(prepareKeys);
afterEach(clearKeys);

async function packagedPersonalMemory() {
  expect(await requiredExecutionMode('personal', undefined, 'test')).toBe('restricted');
  expect(mayOfferTurnTools('personal', 'restricted', true)).toBe(true);
  const read = vi.fn();
  read.mockResolvedValue('Your name is Aster.');
  const turn = { requesterId: 'alice', assistantId: 'assistant',
    executionMode: 'restricted' as const };
  expect(await assistantTurnIdentity(read, turn, 'personal')).toEqual({
    assistantKind: 'personal', approvedPersona: 'Your name is Aster.',
  });
  expect(read).toHaveBeenCalledExactlyOnceWith('alice', 'assistant');
}
it('gives a packaged personal Memory turn tools and its approved persona', packagedPersonalMemory);

async function unavailableKeys(kind: string) {
  if (kind === 'missing') {
    vi.stubEnv('MEMORY_KEY_DIRECTORY', join(directory, 'missing'));
  } else if (kind === 'directory') {
    chmodSync(directory, 0o755);
  } else {
    chmodSync(join(directory, 'fact-key'), 0o644);
  }
  expect(await requiredExecutionMode('personal', undefined, 'test')).toBe('memory_free');
}
it.each(['missing', 'directory', 'file'])('keeps Memory off for %s keys', unavailableKeys);

async function explicitMemoryFree() {
  expect(await requiredExecutionMode('personal', 'memory_free', 'test')).toBe('memory_free');
  expect(await requiredExecutionMode('team', undefined, 'test')).toBe('restricted');
  expect(mayOfferTurnTools('team', 'restricted', true)).toBe(false);
}
it('keeps explicit Memory-free and shared turns as before', explicitMemoryFree);

async function keepsSharedPersonaPrivate() {
  const read = vi.fn();
  read.mockResolvedValue('Your name is Aster.');
  const shared = { requesterId: 'alice', assistantId: 'assistant',
    executionMode: 'restricted' as const, sharingClass: 'shared_only' as const };
  expect(await assistantTurnIdentity(read, shared, 'personal')).toEqual({
    assistantKind: 'personal', approvedPersona: undefined,
  });
  expect(read).not.toHaveBeenCalled();
}
it('keeps the personal persona out of shared input', keepsSharedPersonaPrivate);
