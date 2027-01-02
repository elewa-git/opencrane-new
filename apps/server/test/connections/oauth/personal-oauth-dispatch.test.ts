import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished, vi } from 'vitest';
import { fixture } from '@opencrane/models-runtime-fixture';
import type { Db } from '@opencrane/projections/db';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { readConnectionSelection } from '@opencrane/tools-credentials-choice';
import { personalOAuthRefresh } from '@opencrane/tools-accounts-personal/refresh';
import { history } from '@opencrane/event-store/event-history';
import { personalOAuthFixture } from '../../support/connections/personal-oauth.ts';
import { startConsent, providerDecision } from '../../support/connections/oauth-consent.ts';

async function renewedOAuthFixture() {
  const runtime = await fixture();
  onTestFinished(runtime.close.bind(runtime));
  const oauth = await personalOAuthFixture(undefined, undefined, runtime);
  await oauth.setup.grant('assistant', 'assistant');
  await oauth.provider.app.inject({ method: 'POST', url: '/controls',
    payload: { expiresIn: 15, refuseRefresh: false } });
  const consent = await startConsent(oauth, oauth.sessionCookie);
  const callback = await providerDecision(oauth, consent.consentUrl, 'allow');
  const connected = await oauth.app.inject({ url: callback, headers: { cookie: consent.cookie } });
  expect(connected.statusCode, connected.body).toBe(302);
  const subject = `connection-alice-${oauth.setup.serverId}-${consent.profileId}`;
  const rows = await history(runtime.nats.store, subject, 'test');
  const activation = foldConnection(rows).data?.activation;
  if (activation?.reason !== 'oauth_confirmed') {
    throw new Error('Missing OAuth account');
  }
  // Advance to account expiry while keeping the other evidence within its lifetime.
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(activation.account.expiresAt + 100);
  onTestFinished(clock.mockRestore.bind(clock));
  const settings = { ...oauth.options.personalOAuth, store: runtime.nats.store,
    binding: runtime.binding, loadConfiguration: oauth.options.loadOAuthConfiguration };
  const refresh = personalOAuthRefresh(settings);
  await oauth.provider.app.inject({ method: 'POST', url: '/controls',
    payload: { expiresIn: 3600, refuseRefresh: false } });
  await refresh('alice', oauth.setup.serverId);
  const selection = await readConnectionSelection(runtime.nats.store, runtime.binding,
    'alice', oauth.setup.serverId, { loadConfiguration: settings.loadConfiguration });
  expect(selection).toMatchObject({ status: 'verified', generation: 2 });
  clock.mockRestore();
  return { runtime, oauth, settings, selection, consent };
}

async function dispatchesRenewedAccountThroughGateway() {
  const { runtime, oauth, settings, selection, consent } = await renewedOAuthFixture();
  const connectionAvailable = Promise.withResolvers<void>();
  let redundantLocks = 0;
  async function waitForRenewalConnection<Result>(name: string,
    work: (db: Db) => Promise<Result>) {
    redundantLocks += 1;
    await connectionAvailable.promise;
    return settings.db.lock(name, work);
  }
  const refreshSettings = { ...settings, db: { lock: waitForRenewalConnection } };
  const preparePersonalOAuth = personalOAuthRefresh(refreshSettings);
  runtime.dispatchOptions.credentialDispatch = { ...settings, preparePersonalOAuth };
  const materialRead = vi.spyOn(settings.custody, 'readAccessMaterial');
  onTestFinished(materialRead.mockRestore.bind(materialRead));
  const claims = { ...runtime.t, personalSelections: [{ serverId: oauth.setup.serverId,
    profileId: consent.profileId, selectionRevision: selection.sequence }] };
  const token = await runtime.sign(claims, 'decision-service');
  const member = oauth.policy.record.members[0]!;
  const headers = { ...runtime.headers, 'x-turn-token': token,
    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call',
    'mcp-name': 'read_fixture_quote', 'x-opencrane-gateway-generation':
      String(oauth.policy.record.generation),
    'x-opencrane-record-digest': oauth.policy.record.recordDigest,
    'x-opencrane-server-id': oauth.setup.serverId,
    'x-opencrane-connection-id': oauth.policy.connectionId!,
    'x-opencrane-review-revision': String(member.entry.reviewRevision) };
  const body = JSON.stringify({ jsonrpc: '2.0', id: randomUUID(), method: 'tools/call', params: {
    name: 'read_fixture_quote', arguments: { quoteId: 'DEMO-001' },
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {}, threadId: 'thread', callId: randomUUID() },
  } });
  const path = `/mcp/${oauth.setup.serverId}/${oauth.policy.connectionId}`;
  let result: Response;
  try {
    result = await fetch(`http://127.0.0.1:${runtime.options.port}${path}`,
      { method: 'POST', headers, body });
  } finally {
    connectionAvailable.resolve();
  }
  const diagnostic = `Fresh access needs no renewal connection; gateway returned ${result.status}`;
  expect(redundantLocks, diagnostic).toBe(0);
  expect(result.status, await result.clone().text()).toBe(200);
  expect(await result.json()).toMatchObject({ result: { isError: false,
    structuredContent: { quoteId: 'DEMO-001', actedAs: 'account-a' } } });
  expect(oauth.provider.refreshes()).toBe(1);
  const replacement: unknown = expect.objectContaining({ generation: 2 });
  expect(materialRead).toHaveBeenCalledWith(replacement, expect.anything(), 'oauth');
}
it('dispatches a renewed account without acquiring another renewal connection',
  dispatchesRenewedAccountThroughGateway, 120_000);
