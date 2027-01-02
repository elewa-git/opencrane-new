import { expect, it, onTestFinished, vi } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import { parseEventByType } from '@opencrane/events/parse';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { startConsent, providerDecision } from '../../support/connections/oauth-consent.ts';
import { personalOAuthFixture } from '../../support/connections/personal-oauth.ts';

function isAccountSave(command: AppendCommand) {
  const parsed = parseEventByType(command.event);
  return parsed.success && parsed.event.type === 'connection.created';
}

async function bindsConfirmationToCheckedPosition() {
  const fixture = await personalOAuthFixture();
  const store = fixture.options.store;
  const append = store.append.bind(store);
  let confirmations = 0;
  let confirmation: AppendCommand | undefined;
  async function observeAppend(command: AppendCommand) {
    if (isAccountSave(command)) {
      confirmations++;
      confirmation = command;
    }
    return append(command);
  }
  const observer = vi.spyOn(store, 'append');
  observer.mockImplementation(observeAppend);
  const restore = observer.mockRestore.bind(observer);
  onTestFinished(restore);
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = await providerDecision(fixture, consent.consentUrl, 'allow');
  const request = { url: callback, headers: { cookie: consent.cookie } };
  const completed = await fixture.app.inject(request);
  expect(completed.statusCode, completed.body + JSON.stringify(fixture.logs)).toBe(302);
  expect(confirmations).toBe(1);
  // Keep the completed snapshot while retaining the final settings check.
  expect(confirmation?.expectedGlobalSequence).toBeGreaterThan(0);
  expect(confirmation?.checkAccess).toBeTypeOf('function');
  expect(confirmation?.deadline).toBeLessThanOrEqual(performance.now() + 2000);
}
it('publishes confirmation against its completed access snapshot within the original deadline',
  bindsConfirmationToCheckedPosition, 120_000);

async function refusesAccessChangedAfterSnapshot() {
  const fixture = await personalOAuthFixture();
  const store = fixture.options.store;
  const append = store.append.bind(store);
  async function revokeBeforeAppend(command: AppendCommand) {
    if (isAccountSave(command)) {
      const removal = { memberId: 'alice', removedBy: 'admin' };
      const removed = envelope('test', 'member-alice', 'member.removed', removal);
      await fixture.setup.nats.seed([removed]);
    }
    return append(command);
  }
  const observer = vi.spyOn(store, 'append');
  observer.mockImplementation(revokeBeforeAppend);
  const restore = observer.mockRestore.bind(observer);
  onTestFinished(restore);
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = await providerDecision(fixture, consent.consentUrl, 'allow');
  const request = { url: callback, headers: { cookie: consent.cookie } };
  const completed = await fixture.app.inject(request);
  const refusedStatuses = [403, 409];
  expect(refusedStatuses).toContain(completed.statusCode);
  const subject = `connection-alice-${fixture.setup.serverId}-${consent.profileId}`;
  const rows = await history(store, subject, 'test', performance.now() + 10_000);
  const state = foldConnection(rows);
  expect(state.data).toBeUndefined();
  expect(fixture.provider.exchanges()).toBe(1);
}
it('refuses an access change after the confirmation snapshot before its native write',
  refusesAccessChangedAfterSnapshot, 120_000);

async function refusesExpiredSnapshot() {
  const fixture = await personalOAuthFixture();
  const store = fixture.options.store;
  const append = store.append.bind(store);
  async function delayConfirmation(command: AppendCommand) {
    if (isAccountSave(command)) {
      await delay(2100);
    }
    return append(command);
  }
  const observer = vi.spyOn(store, 'append');
  observer.mockImplementation(delayConfirmation);
  const restore = observer.mockRestore.bind(observer);
  onTestFinished(restore);
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = await providerDecision(fixture, consent.consentUrl, 'allow');
  const request = { url: callback, headers: { cookie: consent.cookie } };
  const completed = await fixture.app.inject(request);
  expect(completed.statusCode).toBe(409);
  const subject = `connection-alice-${fixture.setup.serverId}-${consent.profileId}`;
  const rows = await history(store, subject, 'test', performance.now() + 10_000);
  const state = foldConnection(rows);
  expect(state.data).toBeUndefined();
}
it('refuses a confirmation whose original access deadline expires before its native write',
  refusesExpiredSnapshot, 120_000);
