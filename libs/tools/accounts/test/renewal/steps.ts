/** @file Arrange a confirmed test account and call individual renewal steps with its original identity. */
import { expect, vi } from 'vitest';
import { history } from '@opencrane/event-store/event-history';
import type { Db } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections/postgres';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  ProviderMode,
  exchangeFixture,
  confirmAccount,
} from '../../../../../tests/fixtures/credentials/src/provider.ts';
import {
  events,
  consentBinding,
  storage,
} from '../../../../../tests/fixtures/credentials/src/runtime.ts';

/** Require an account activated by OAuth before preparing a renewal. */
const oauthConfirmation = 'oauth_confirmed';

const renewableLifetimeSeconds = 120;
const renewalWindowMs = 30_000;

/** Confirm a signed account and advance the test clock until its token is due. */
export async function refreshFixture(mode: string = ProviderMode.Valid)
{
  const test = await exchangeFixture(mode, true, renewableLifetimeSeconds);
  const evidence = await test.run();
  const confirmationStatus = expect((await confirmAccount(test, evidence)).status);
  confirmationStatus.toBe('saved');
  const rows = await history(events.store, test.subject, 'test');
  const generation = foldConnection(rows).data!;
  if (generation.activation.reason !== oauthConfirmation) {
    throw new Error('Fixture confirmation missing');
  }
  const input = { ...test.command, changeRef: 'refresh-first',
    expectedSequence: rows[2]!.sequence, expectedGeneration: 1 };
  const dueAt = generation.activation.account.expiresAt - renewalWindowMs;
  const dateNowSpy = vi.spyOn(Date, 'now');
  dateNowSpy.mockReturnValue(dueAt);
  async function start(raw = input, session = test.session, restart = false)
  {
    const { startPersonalOAuthRefresh } = await import('../../src/oauth/oauth-refresh.ts');
    const custody = restart ? test.store.restart() : test.custody;
    return startPersonalOAuthRefresh(events.store, consentBinding, session, custody,
      raw, test.loader.loadConfiguration, pgDb(storage.queue));
  }
  async function close()
  {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
  return { ...test, input, start, close, generation, dueAt,
    get refreshSends()
    {
      return test.refreshSends;
    },
    get sends()
    {
      return test.sends;
    } };
}

/** Request the right to send once, including recovery on a new client. */
export async function claimRefresh(test: Awaited<ReturnType<typeof refreshFixture>>,
  input = test.input, session = test.session, restart = false,
  db: Pick<Db, 'lock'> = pgDb(storage.queue))
{
  const { claimPersonalOAuthRefresh } = await import('../../src/oauth/oauth-refresh.ts');
  const custody = restart ? test.store.restart() : test.custody;
  return claimPersonalOAuthRefresh(events.store, consentBinding, session, custody,
    input, test.loader.loadConfiguration, db);
}

/** Exchange the claim against the local provider without saving the new generation. */
export async function sendRefresh(test: Awaited<ReturnType<typeof refreshFixture>>,
  live?: Awaited<ReturnType<typeof claimRefresh>>, restart = false,
  network = test.providerFixture.network)
{
  const { exchangePersonalOAuthRefresh } = await import('../../src/oauth/oauth-refresh-worker.ts');
  const custody = restart ? test.store.restart() : test.custody;
  return exchangePersonalOAuthRefresh(events.store, consentBinding, test.session, custody,
    test.input, test.loader.loadConfiguration, pgDb(storage.queue), live, network);
}

/** Save or recover the response under the original account lock. */
export async function saveRefresh(test: Awaited<ReturnType<typeof refreshFixture>>,
  live?: Awaited<ReturnType<typeof claimRefresh>>, restart = false)
{
  const { savePersonalOAuthRefresh } = await import('../../src/oauth/oauth-refresh-save.ts');
  const custody = restart ? test.store.restart() : test.custody;
  return savePersonalOAuthRefresh(events.store, consentBinding, test.session, custody,
    test.input, test.loader.loadConfiguration, pgDb(storage.queue), live,
    test.providerFixture.network);
}
