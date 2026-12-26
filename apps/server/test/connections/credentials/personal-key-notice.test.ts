/** @file Check what a member sees when a granted tool still needs a personal account. */

import assert from 'node:assert/strict';
import { it, onTestFinished } from 'vitest';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { fixture } from '@opencrane/models/testing';
import { personalConnectionNeeds } from '@opencrane/tools-accounts/personal/needs';
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';

import { ActorId } from '../../conversations/examples.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';
import { IntegrationExample } from '../../tools/integrations/support/examples.ts';
import { AccountHint } from '../account-examples.ts';

const fixtureTimeoutMs = 120_000;

/** Refuse any attempt to save a key while building a connection notice. */
function stage(): never
{
  throw new Error('A connection notice cannot save credentials');
}

/** Distinguish missing settings from a missing key and withhold the tool before setup. */
async function missingKeyExplainsConnection()
{
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const setup = await personalKeyFixture(runtime);
  await setup.publish();
  await setup.project();
  const member = ActorId.Alice;
  const assistant = IntegrationExample.Assistant;
  await setup.grant(member);
  await setup.grant(assistant, assistant);
  const options = { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding };
  const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
  const notice = { serverId: setup.serverId, name: 'OpenCrane demo' };
  const unavailable = await personalConnectionNeeds(options, member, assistant, config);
  assert.deepEqual(unavailable, [{ ...notice, reason: AccountHint.Setup }]);

  const personalKeys = { db: setup.db, custody: { stage }, verify: setup.verify };
  const installed = { ...options, personalKeys };
  const needs = await personalConnectionNeeds(installed, member, assistant, config);
  assert.deepEqual(needs, [notice]);

  const readers = turnToolReaders(options);
  const input = {
    rows: [{ serverId: setup.serverId }],
    requesterId: member,
    assistantId: assistant,
    baseMessageBytes: 0,
    ...readers,
  };
  const offered = await buildTurnTools(input);
  assert.deepEqual(offered, []);
}

it('tells a granted member without a key which server needs a connection',
  missingKeyExplainsConnection, fixtureTimeoutMs);
