import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import { expect, it, onTestFinished } from 'vitest';
import { fixture } from '@opencrane/models/testing';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { personalConnectionNeeds } from '@opencrane/tools-accounts/personal/needs';

async function missingKeyExplainsConnection() {
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const setup = await personalKeyFixture(runtime);
  await setup.publish();
  await setup.project();
  await setup.grant('alice');
  await setup.grant('assistant', 'assistant');
  const options = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding };
  const config = testAuthConfig({ expectedOrgId: 'org-acme' });
  const unavailable = await personalConnectionNeeds(options, 'alice', 'assistant', config);
  expect(unavailable).toEqual([{ serverId: setup.serverId, name: 'OpenCrane demo',
    reason: 'setup_required' }]);
  function stage(): never {
    throw new Error('A connection notice cannot save credentials');
  }
  const installed = { ...options, personalKeys: { db: setup.db, custody: { stage }, verify: setup.verify } };
  const needs = await personalConnectionNeeds(installed, 'alice', 'assistant', config);
  expect(needs).toEqual([{ serverId: setup.serverId, name: 'OpenCrane demo' }]);
  const readers = turnToolReaders(options);
  const offered = await buildTurnTools({ rows: [{ serverId: setup.serverId }],
    requesterId: 'alice', assistantId: 'assistant', baseMessageBytes: 0, ...readers });
  expect(offered).toEqual([]);
}
it('tells a granted member without a key which server needs a connection',
  missingKeyExplainsConnection, 120_000);
