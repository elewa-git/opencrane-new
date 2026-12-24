import { createHash } from 'node:crypto';
import type { natsFixture } from '@opencrane/event-store/testing';
import { envelope } from '@opencrane/event-store/model-event';

export async function seedKeyAssistant(nats: Awaited<ReturnType<typeof natsFixture>>,
  userId: string, assistantId = userId, kind: 'personal' | 'team' = 'personal') {
  const data = { assistantId, ownerId: userId, kind };
  const created = envelope('test', `assistant-${assistantId}`, 'assistant.created', data);
  await nats.seed([created]);
}

export function releaseDigest(value: unknown) {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(value));
  return hash.digest('hex');
}
