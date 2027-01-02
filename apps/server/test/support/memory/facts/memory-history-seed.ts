import { readToolPolicy } from '@opencrane/tools-review/choices';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

export async function seedMemoryHistory(store: EventStore,
  seed: (events: StoredEvent['event'][]) => Promise<unknown>, count: number) {
  const policy = await readToolPolicy(store, 'test', 'memory');
  const checks = count - 500;
  const events: StoredEvent['event'][] = [];
  const checkedAtMs = Date.now();
  const checkedAt = new Date(checkedAtMs).toISOString();
  const expiresAt = new Date(checkedAtMs + 300_000).toISOString();
  for (let index = 0; index < checks; index++) {
    const data = { serverId: 'memory', outcome: 'unchanged',
      schemaDigest: policy.catalogue!.schemaDigest, checkedAt, expiresAt };
    events.push(envelope('test', 'mcp-memory', 'mcp.catalogue_checked', data));
  }
  for (let index = 0; index < 250; index++) {
    const data = { memberId: `sample-${index}`, email: `sample-${index}@example.test`,
      displayName: 'Sample member', role: 'member' };
    events.push(envelope('test', `member-sample-${index}`, 'member.joined', data));
  }
  for (let index = 0; index < 125; index++) {
    const settings = { assistantId: 'sample', changedBy: 'alice',
      changedFields: ['active'], active: true };
    events.push(envelope('test', 'assistant-sample', 'assistant.settings_changed', settings));
    const profile = { userId: 'sample', serverId: 'sample', profile: `sample-${index}`,
      secretRef: `secret:sample-${index}` };
    events.push(envelope('test', `connection-sample-sample-sample-${index}`,
      'connection.created', profile));
  }
  await seed(events);
}
