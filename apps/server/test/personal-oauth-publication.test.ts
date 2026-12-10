import { expect, it, onTestFinished, vi } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import type { AppendCommand } from '@opencrane/event-store';
import { history, foldConnection, envelope } from '@opencrane/models';
import { startConsent, providerDecision } from './support/oauth-consent.ts';
import { personalOAuthFixture } from './support/personal-oauth.ts';

async function bindsConfirmationToCheckedPosition() {
  const fixture = await personalOAuthFixture();
  const store = fixture.options.store;
  const append = store.append.bind(store);
  let confirmations = 0;
  let confirmation: AppendCommand | undefined;
  async function observeAppend(command: AppendCommand) {
    const event = command.event as { type?: string };
    if (event.type === 'connection.created') {
      confirmations++;
      confirmation = command;
    }
    return append(command);
  }
  const observer = vi.spyOn(store, 'append');
  observer.mockImplementation(observeAppend);
  onTestFinished(observer.mockRestore);
  const consent = await startConsent(fixture, fixture.sessionCookie);
  const callback = await providerDecision(fixture, consent.consentUrl, 'allow');
  const request = { url: callback, headers: { cookie: consent.cookie } };
  const completed = await fixture.app.inject(request);
  expect(completed.statusCode, completed.body + JSON.stringify(fixture.logs)).toBe(302);
  expect(confirmations).toBe(1);
  // Bind the completed access check to the native write, without starting it again.
  expect(confirmation?.expectedGlobalSequence).toBeGreaterThan(0);
  expect(confirmation?.checkAccess).toBeUndefined();
  expect(confirmation?.deadline).toBeLessThanOrEqual(performance.now() + 2000);
}
it('publishes confirmation against its completed access snapshot within the original deadline',
  bindsConfirmationToCheckedPosition, 120_000);

async function refusesAccessChangedAfterSnapshot() {
  const fixture = await personalOAuthFixture();
  const store = fixture.options.store;
  const append = store.append.bind(store);
  async function revokeBeforeAppend(command: AppendCommand) {
    const event = command.event as { type?: string };
    if (event.type === 'connection.created') {
      const removal = { memberId: 'alice', removedBy: 'admin' };
      const removed = envelope('test', 'member-alice', 'member.removed', removal);
      await fixture.setup.nats.seed([removed]);
    }
    return append(command);
  }
  const observer = vi.spyOn(store, 'append');
  observer.mockImplementation(revokeBeforeAppend);
  onTestFinished(observer.mockRestore);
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
    const event = command.event as { type?: string };
    if (event.type === 'connection.created') {
      await delay(2100);
    }
    return append(command);
  }
  const observer = vi.spyOn(store, 'append');
  observer.mockImplementation(delayConfirmation);
  onTestFinished(observer.mockRestore);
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
