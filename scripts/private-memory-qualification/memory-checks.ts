import { createHash, randomUUID } from 'node:crypto';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import type { MemoryIdentity } from '@opencrane/events-memory-records';
import { memoryJourney } from './memory-journey.ts';

export async function checkMemory(
  name: 'invalidation' | 'unrelatedActivity' | 'requesterIsolation' |
    'sessionIsolation' | 'stopReconnect' | 'replacementReload',
  siloId: string,
) {
  const silo = process.env['SILO_ID'];
  const directory = process.env['MEMORY_KEY_DIRECTORY'];
  if (!silo || !directory) throw new Error('journey_unavailable');
  const hash = createHash('sha256');
  hash.update(silo);
  if (`sha256:${hash.digest('hex')}` !== siloId) throw new Error('journey_unavailable');
  const keys = memoryKeys(directory);
  function encode(identity: MemoryIdentity) {
    keys.provision(identity);
    return keys.encrypt(identity, randomUUID());
  }
  const connection = await connectEventStore();
  try {
    for (const kind of ['corrected', 'forgotten'] as const) {
      const identity = randomUUID();
      const journey = memoryJourney(connection.store, silo, identity, identity, randomUUID(), encode);
      await journey.start();
      if (name === 'invalidation') {
        await journey.exactInvalidation(kind);
      } else if (name === 'unrelatedActivity') {
        await journey.unrelatedChange(kind);
      } else if (name === 'replacementReload') {
        await journey.replacementReload(kind);
      } else if (name === 'stopReconnect') {
        await journey.stopReconnect(kind);
      } else {
        let otherRequester = identity;
        if (name === 'requesterIsolation') otherRequester = randomUUID();
        await journey.isolatedContext(kind, otherRequester);
      }
    }
  } finally {
    await connection.close();
  }
}
