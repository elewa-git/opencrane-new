import type { EventEnvelope } from '@opencrane/events';
import { grantStream } from '@opencrane/authz';
import { envelope } from '@opencrane/models';

export const loadedChanges = ['correct', 'forget', 'member_read', 'assistant_read',
  'member_mcp', 'assistant_mcp'] as const;
export type LoadedChange = typeof loadedChanges[number];
export type MemoryChangeWriter = (subject: string, type: string, data: unknown) => Promise<unknown>;
type MemoryEventSeed = (events: EventEnvelope[]) => Promise<void>;

export async function writeLoadedMemoryChange(writer: MemoryChangeWriter, scopeId: string,
  change: LoadedChange, memoryId: string) {
  if (change === 'forget' || change === 'correct') {
    const fields = { scopeId, memoryId };
    if (change === 'forget') {
      await writer(`scope-${scopeId}`, 'memory.forgotten', fields);
    } else {
      const corrected = { ...fields, ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        keyId: `key:${'a'.repeat(64)}` };
      await writer(`scope-${scopeId}`, 'memory.corrected', corrected);
    }
    return;
  }
  const resourceType = change.endsWith('read') ? 'memory_read' : 'mcp_server';
  const resourceId = resourceType === 'memory_read' ? scopeId : 'memory';
  const granteeKind = change.startsWith('member') ? 'member' : 'assistant';
  const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
  const revoked = { resourceType, resourceId, granteeKind, granteeId, revokedBy: 'alice' };
  // Leave IAM and notifications behind. Saved revocation alone must prevent the send.
  await writer(grantStream(resourceType, resourceId), 'grant.revoked', revoked);
}

export async function seedMemoryChange(seed: MemoryEventSeed, subject: string, type: string,
  data: unknown) {
  // Save the event alone while admission waits. Leave unrelated projection work behind.
  const event = { ...envelope('test', subject, type, data), source: 'opencrane-server' };
  await seed([event]);
}
