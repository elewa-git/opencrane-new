import { expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { conversationKeys } from '@opencrane/projections-conversations-key-custody';
import { personalKeyHandler } from '@opencrane/secrets-onboarding/personal';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { lifecycleHandlers } from '@opencrane/computers-lifecycle';
import { database } from '@opencrane/projections-database/testing';

async function preparesOnce() {
  const nats = await natsFixture();
  const storage = await database('pg');
  const directory = await mkdtemp(`${tmpdir()}/personal-keys-`);
  const keys = conversationKeys(directory);
  const handler = personalKeyHandler(nats.store, keys);
  const fixture = event('joined', 'member-alice', 'member.joined');
  const joined = { ...fixture, data: { ...fixture.data, personalAssistant: 'none' } };
  try {
    expect(dispatcherHandlerNames({ PERSONAL_KEY_DIRECTORY: directory }))
      .toContain('prepare-personal-key');
    await handler.handle(joined, storage.db);
    expect(await readdir(directory)).toEqual([]);
    await nats.seed([joined]);
    await handler.handle(joined, storage.db);
    const filenames = await readdir(directory);
    expect(filenames).toHaveLength(1);
    const filename = `${directory}/${filenames[0]!}`;
    const originalKey = await readFile(filename);
    await handler.handle(joined, storage.db);
    const encrypted = keys.encrypt('test', 'personal:alice', 'private answer');
    await nats.stop();
    await nats.restart();
    const reopened = conversationKeys(directory);
    const restartedHandler = personalKeyHandler(nats.store, reopened);
    await restartedHandler.handle(joined, storage.db);
    expect(await readFile(filename)).toEqual(originalKey);
    expect(reopened.decrypt('test', 'personal:alice', encrypted)).toBe('private answer');
    await rm(filename);
    await restartedHandler.handle(joined, storage.db);
    expect(await readFile(filename)).not.toEqual(originalKey);
    const createAssistant = lifecycleHandlers(nats.store)[0];
    await createAssistant.handle(joined, storage.db);
    expect(await nats.store.head()).toBe(1);
    const removed = event('removed', 'member-alice', 'member.removed');
    await nats.seed([removed]);
    await rm(filename);
    await handler.handle(joined, storage.db);
    expect(await readdir(directory)).toEqual([]);
    const owner = event('bootstrap', 'member-bootstrap-owner', 'silo.owner_bootstrapped');
    await nats.seed([owner]);
    await handler.handle(owner, storage.db);
    expect(await readdir(directory)).toHaveLength(1);
    expect(await nats.store.head()).toBe(3);
  } finally {
    await storage.close();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
}
it('prepares one private key across delivery and restart without provisioning an assistant',
  preparesOnce);
