import { expect, it } from 'vitest';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { jetstream, jetstreamManager } from '@nats-io/jetstream';
import { EventStore } from '@opencrane/event-store/jetstream';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';

async function checksAccountPositionAtNats() {
  const fixture = await natsFixture();
  try {
    const client = jetstream(fixture.connection);
    const manager = await jetstreamManager(fixture.connection);
    const store = new EventStore(client, manager);
    const definition = getEventDefinition('connection.created')!;
    const created = { ...event('account', 'connection-consent', definition.type),
      data: definition.example };
    const publish = client.publish.bind(client);
    let injected = false;
    async function saveActivityBeforePublish(...args: Parameters<typeof publish>) {
      if (!injected) {
        injected = true;
        await fixture.seed([event('activity')]);
      }
      return publish(...args);
    }
    client.publish = saveActivityBeforePublish;
    const command = { event: created, expectedSequence: 0, expectedGlobalSequence: 0,
      expectedSubject: 'connection-*', historyChecked: true as const };
    expect(await store.append(command)).toEqual({ status: 'conflict' });
    expect(injected).toBe(true);
    expect(await fixture.store.head('connection-consent')).toBe(0);
    const checked = { ...command, expectedGlobalSequence: await fixture.store.head() };
    expect(await store.append(checked)).toEqual({ status: 'appended', sequence: 2 });
  } finally {
    await fixture.close();
  }
}
it('checks the saved account access position atomically when NATS receives the write',
  checksAccountPositionAtNats);
