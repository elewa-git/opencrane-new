/** @file Check who can keep and use a connection after a membership change. */
/* eslint max-lines: ["error", { max: 4681, skipBlankLines: true, skipComments: true }] */
import { saveCompanyBearerConnection, foldCompanyConnection } from '../src/company-bearer.ts';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { prepareCompanyOAuthAttempt } from '@opencrane/tools-accounts/testing/company';
import { changeCompanyOptIn } from '@opencrane/tools-accounts/company/opt-in';
import { OpenFgaClient } from '@openfga/sdk';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import * as memberAuthority from '@opencrane/people/member-authority';
import { consentConfigurationWaits, consentWaits } from './support/consent-waits.ts';
import { open } from 'node:fs/promises';
import { scanConnections } from '@opencrane/tools-accounts/scan';
import type { ScanInput, ScanRecord } from '../../../../tests/fixtures/credentials/src/maintenance/scan.types.ts';
import { connectionRevokedDataSchema } from '@opencrane/events-connections/profiles';
import {
  companyConnectionRefreshedDataSchema, connectionRefreshedDataSchema,
} from '@opencrane/events-connections/accounts';
import { parseEventByType } from '@opencrane/events/parse';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import { createLogger } from '@opencrane/observability';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionCleanupHandler } from '@opencrane/tools-accounts/cleanup';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { rm, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { databases, until } from '@opencrane/authz/testing';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Db, Query } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections/postgres';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { saveBearerConnection } from '../src/bearer-connections.ts';
import { reconcileConnectionPage, reconcileConnectionStage } from '@opencrane/tools-accounts/testing/maintenance';
import { withConnectionStage } from '@opencrane/secrets/connection-stage-lock';
import { z } from 'zod';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';
import { prepareOAuthAttempt } from '@opencrane/tools-accounts/testing/consent';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import {
  closeServers,
  fixture,
  material,
  keyring,
} from '../../../../tests/fixtures/credentials/src/custody.ts';
import {
  nextCandidate,
  useDuplicateExpiryBroker,
  events,
  waitForDuplicateExpiry,
  consentBinding,
  storage,
  startReconciliation,
  stopReconciliation,
} from '../../../../tests/fixtures/credentials/src/runtime.ts';
import {
  callbackFixture,
  changeConsentAccess,
  consentStartFixture,
  oauthFixture,
} from '../../../../tests/fixtures/credentials/src/consent.ts';
import {
  exchangeFixture,
  confirmAccount,
} from '../../../../tests/fixtures/credentials/src/provider.ts';
import {
  refreshFixture,
  claimRefresh,
  sendRefresh,
  saveRefresh,
} from '@opencrane/tools-accounts/testing/renewal';

const stage: ConnectionStage = {
  siloId: 'silo-a', userId: 'member-a', serverId: 'server-a', connectionId: 'install-a',
  profileId: 'profile-a', purpose: 'personal', generation: 1, endpointDigest: 'a'.repeat(64),
  operationId: 'operation-a', expectedSequence: 0, appendUntil: 123456789,
};
afterEach(closeServers);

async function recoversRecordedCreate() {
  const store = await fixture();
  const first = await store.custody.stage(stage, material);
  expect(first.status).toBe('staged');
  const expectedRecovery = { status: 'recovered', identity: first.identity };
  const recovered = await store.restart().recover(stage);
  expect(recovered).toEqual(expectedRecovery);
  const attempts = [store.custody.stage(stage, material), store.restart().stage(stage, material)];
  const repeated = await Promise.all(attempts);
  expect(repeated[0]).toEqual(expectedRecovery);
  expect(repeated[1]).toEqual(expectedRecovery);
  expect(store.creates).toBe(1);
  expect(JSON.stringify(first).includes(material)).toBe(false);
  const filenames = await readdir(store.directory);
  for (const filename of filenames) {
    const path = `${store.directory}/${filename}`;
    expect((await readFile(path, 'utf8')).includes(material)).toBe(false);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  }
  const changedGeneration = { ...stage, generation: 2 };
  expect((await store.restart().stage(changedGeneration, material)).status).toBe('conflict');
}
it('recovers one recorded private generation across restart and retries', recoversRecordedCreate);

async function claimsCallbackOnce(failure: string) {
  await useDuplicateExpiryBroker();
  const test = await callbackFixture();
  const originalMaterial = test.store.secret.data.token;
  const append = events.store.append.bind(events.store);
  async function loseReply(command: AppendCommand) {
    await append(command);
    return { status: 'unavailable' as const, cause: new Error('private-callback-canary') };
  }
  const fault = vi.spyOn(events.store, 'append');
  if (failure === 'lost-reply') {
    fault.mockImplementationOnce(loseReply);
  }
  try {
    const results = await Promise.all([test.callback(), test.callback()]);
    function wasClaimed(result: Awaited<ReturnType<typeof test.callback>>) {
      return result.status === 'claimed';
    }
    expect(results.filter(wasClaimed)).toHaveLength(1);
    const claims = await test.claims();
    expect(claims).toHaveLength(1);
    const privateText = Buffer.from(originalMaterial, 'base64').toString();
    const privateData = z.object({ state: z.string(), verifier: z.string() })
      .parse(JSON.parse(privateText));
    const publicText = JSON.stringify({ results, claims });
    for (const value of ['private-callback-canary', privateData.state, privateData.verifier]) {
      expect(publicText).not.toContain(value);
    }
    const rows = await history(events.store, test.subject, 'test');
    const effects = vi.spyOn(globalThis, 'fetch');
    expect(foldConnection(rows).status).toBe('unavailable');
    expect(effects).not.toHaveBeenCalled();
    const probe = envelope('test', `member-dedup-${test.session.userId}`, 'member.joined', {
      memberId: 'probe', email: 'probe@example.test', displayName: 'Probe',
      role: 'member' }, claims[0]!.event.id);
    await waitForDuplicateExpiry(probe, claims[0]!.sequence);
    fault.mockClear();
    expect(await test.callback(test.input, true)).toEqual({ status: 'unknown' });
    expect(effects).not.toHaveBeenCalled();
    expect(fault).not.toHaveBeenCalled();
    expect(await test.claims()).toEqual(claims);
    expect(test.store.creates).toBe(2);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['race', 'lost-reply'])(
  'claims one OAuth callback after %s and refuses restart beyond broker deduplication',
  claimsCallbackOnce);

async function refusesCallback(change: string) {
  const test = await callbackFixture();
  let input = test.input;
  const parameters = input.parameters;
  if (change === 'state') parameters.set('state', 'x'.repeat(43));
  else if (change === 'missing-code') parameters.delete('code');
  else if (change === 'empty-code') parameters.set('code', '');
  else if (change === 'malformed-code') parameters.set('code', 'bad\ncode');
  else if (change === 'long-code') parameters.set('code', 'x'.repeat(4097));
  else if (change.startsWith('duplicate-')) {
    const key = change.slice('duplicate-'.length);
    parameters.append(key, parameters.get(key) ?? 'extra');
  } else if (change === 'issuer') parameters.set('iss', 'https://foreign.example.test/');
  else if (change === 'missing-issuer') parameters.delete('iss');
  else if (change === 'redirect') input = { ...input, redirectUri: 'https://other.example.test/' };
  else if (change === 'provider') input = { ...input, serverId: 'other-server' };
  else if (change === 'profile') input = { ...input, profileId: 'other-profile' };
  else if (change === 'installation') input = { ...input, connectionId: 'other-installation' };
  else if (change === 'session') test.session.sessionDigest = 'd'.repeat(64);
  else if (change === 'member') test.session.userId = 'other-member';
  else if (change === 'revision') test.session.memberRevision += 1;
  else if (change === 'silo') test.session.siloId = 'foreign';
  else if (change === 'scopes') test.configuration.protocolScopes.push('extra');
  else if (change === 'uid') test.store.secret.metadata.uid = 'recreated';
  else if (change === 'version') test.store.secret.metadata.resourceVersion = '2';
  else if (change === 'verifier') test.store.secret.data.token = Buffer.from('{}').toString('base64');
  else if (change === 'expiry') {
    vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil);
  } else await changeConsentAccess(test, change);
  try {
    expect(await test.callback(input)).toEqual({ status: 'unknown' });
    expect(await test.claims()).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['state', 'missing-code', 'empty-code', 'malformed-code', 'long-code',
  'duplicate-state', 'duplicate-code', 'duplicate-iss', 'duplicate-extra', 'issuer',
  'missing-issuer', 'redirect', 'provider', 'profile', 'installation', 'session', 'member',
  'revision', 'silo', 'scopes', 'configuration', 'uid', 'version', 'verifier', 'expiry',
  'removed', 'rejoined', 'policy', 'disabled'])(
  'refuses OAuth callback with zero claims for changed %s', refusesCallback);

async function refusesCallbackPublication(change: string) {
  const test = await callbackFixture();
  const append = events.store.append.bind(events.store);
  async function changeBeforePublication(command: AppendCommand) {
    fault.mockRestore();
    await changeConsentAccess(test, change);
    return append(command);
  }
  const fault = vi.spyOn(events.store, 'append').mockImplementationOnce(changeBeforePublication);
  try {
    expect(await test.callback()).toEqual({ status: 'unknown' });
    expect(await test.claims()).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['removed', 'policy', 'disabled'])(
  'refuses OAuth callback when %s changes during publication', refusesCallbackPublication);

async function expiresCallbackAfterWait(point: string) {
  const test = await callbackFixture();
  const head = events.store.head.bind(events.store);
  let appended = false;
  let configurationRead = false;
  let crossedDeadline = false;
  function loadFinalConfiguration() {
    configurationRead = appended;
    return Promise.resolve(test.configuration);
  }
  const append = events.store.append.bind(events.store);
  async function observeAppend(command: AppendCommand) {
    const result = await append(command);
    appended = true;
    return result;
  }
  async function expireAfterRead(subject?: string, deadline?: number) {
    const result = await head(subject, deadline);
    if (configurationRead && subject === undefined) {
      crossedDeadline = true;
      if (point === 'expiry') {
        vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil);
      } else {
        vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 2001);
      }
    }
    return result;
  }
  vi.spyOn(test.loader, 'loadConfiguration').mockImplementation(loadFinalConfiguration);
  vi.spyOn(events.store, 'append').mockImplementation(observeAppend);
  vi.spyOn(events.store, 'head').mockImplementation(expireAfterRead);
  try {
    expect(await test.callback()).toEqual({ status: 'unknown' });
    expect(crossedDeadline).toBe(true);
    expect(await test.claims()).toHaveLength(1);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['expiry', 'deadline'])(
  'refuses OAuth callback continuation when final read crosses %s', expiresCallbackAfterWait);

async function refusesCallbackCustodyWait(change: string) {
  const test = await callbackFixture();
  function expireRead() {
    if (change === 'expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil);
    } else {
      test.store.secret.metadata.uid = 'recreated-during-read';
    }
  }
  test.store.onRead(expireRead);
  try {
    expect(await test.callback()).toEqual({ status: 'unknown' });
    expect(await test.claims()).toHaveLength(0);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['expiry', 'uid'])(
  'refuses OAuth callback when %s changes during private reads', refusesCallbackCustodyWait);

async function checksCallbackFinalConfiguration(change: string) {
  const test = await callbackFixture();
  const append = events.store.append.bind(events.store);
  let appended = false;
  async function observeAppend(command: AppendCommand) {
    const result = await append(command);
    appended = true;
    return result;
  }
  async function changeConfiguration() {
    if (appended) {
      appended = false;
      if (change === 'unrelated') {
        const unrelated = envelope('test', 'member-other', 'member.joined', {
          memberId: 'other', email: 'other@example.test', displayName: 'Other',
          role: 'member' });
        await events.seed([unrelated]);
      } else {
        await changeConsentAccess(test, change);
      }
    }
    return test.configuration;
  }
  vi.spyOn(events.store, 'append').mockImplementation(observeAppend);
  vi.spyOn(test.loader, 'loadConfiguration').mockImplementation(changeConfiguration);
  try {
    const result = await test.callback();
    if (change === 'unrelated') {
      expect(result.status).toBe('claimed');
    } else {
      expect(result).toEqual({ status: 'unknown' });
    }
    expect(await test.claims()).toHaveLength(1);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['removed', 'policy', 'disabled', 'configuration', 'unrelated'])(
  'checks OAuth callback access after final configuration wait: %s',
  checksCallbackFinalConfiguration);

async function startsPrivateConsent() {
  const test = await consentStartFixture();
  const started = await test.start();
  expect(started.status).toBe('started');
  if (started.status !== 'started') {
    throw new Error('Fixture start failed');
  }
  const url = new URL(started.consentUrl);
  expect(url.origin + url.pathname).toBe('https://identity.example.test/consent');
  const state = url.searchParams.get('state');
  const challenge = url.searchParams.get('code_challenge');
  const nonce = url.searchParams.get('nonce');
  expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  expect(Object.fromEntries(url.searchParams)).toEqual({ response_type: 'code',
    client_id: 'fixture', redirect_uri: 'https://app.example.test/api/my/tools/oauth/callback',
    scope: 'openid read', state, nonce, code_challenge: challenge, code_challenge_method: 'S256' });
  expect(started.changeRef).toBe(test.command.changeRef);
  const rows = await history(events.store, test.subject, 'test');
  expect(rows).toHaveLength(1);
  expect(rows[0]!.event.type).toBe('connection.oauth_started');
  const privateData = Buffer.from(test.store.secret.data.token, 'base64').toString();
  const saved = z.object({ state: z.string(), verifier: z.string(), nonce: z.string() })
    .parse(JSON.parse(privateData));
  expect(nonce).toBe(saved.nonce);
  expect(JSON.stringify(rows)).not.toContain(saved.nonce);
  expect(url.searchParams.get('state')).toBe(saved.state);
  expect(JSON.stringify({ started, rows })).not.toContain(saved.verifier);
  expect(JSON.stringify(rows)).not.toContain(saved.state);
  expect(foldConnection(rows).status).toBe('unavailable');
  expect(await test.start()).toEqual(started);
  expect(test.store.creates).toBe(1);
}
it('records private consent before returning only its approved URL', startsPrivateConsent);

async function refusesConsentInput(change: string) {
  const test = await consentStartFixture();
  let command: typeof test.command & { consentEndpoint?: string } = test.command;
  if (change === 'non-owner' || change === 'admin-as-owner') {
    if (change === 'admin-as-owner') {
      const role = envelope('test', `member-${test.session.userId}`, 'member.role_changed', {
        memberId: test.session.userId, previousRole: 'member', newRole: 'admin', changedBy: 'admin',
      });
      await events.seed([role]);
      await memberAuthorisation(consentBinding).handler.handle(role, pgDb(storage.queue));
      test.session.memberRevision = await events.store.head(role.subject);
    }
    command = { ...test.command, userId: 'someone-else' };
  } else if (change === 'silo') {
    test.session.siloId = 'foreign';
  } else if (change === 'destination') {
    command = { ...test.command, consentEndpoint: 'https://unapproved.example.test/' };
  } else if (change === 'stale-config') {
    test.configuration.policyRevision += 1;
  } else if (change === 'credentials' || change === 'redirect') {
    test.configuration.consentEndpoint = change === 'credentials'
      ? 'https://user:canary@identity.example.test/consent'
      : 'https://identity.example.test/consent?redirect_uri=https://unapproved.example.test/';
  } else {
    await changeConsentAccess(test, change);
  }
  expect(await test.start(command)).toEqual({ status: 'unknown' });
  expect(await events.store.head(test.subject)).toBe(0);
  expect(test.store.creates).toBe(0);
}
it.each(['non-owner', 'admin-as-owner', 'silo', 'removed', 'rejoined', 'disabled',
  'stale-config', 'policy', 'credentials', 'redirect', 'destination'])(
  'refuses private consent before append or URL release: %s', refusesConsentInput);

async function refusesChangedStart(change: string) {
  const test = await consentStartFixture();
  expect((await test.start()).status).toBe('started');
  const sequence = await events.store.head(test.subject);
  let command = test.command;
  if (change === 'session') {
    test.session.sessionDigest = 'd'.repeat(64);
  } else if (change === 'profile') {
    command = { ...command, profileId: 'another-profile' };
  } else {
    await changeConsentAccess(test, change);
  }
  expect(await test.start(command)).toEqual({ status: 'unknown' });
  expect(await events.store.head(test.subject)).toBe(sequence);
  const changedSubject = `connection-${test.session.userId}-${test.command.serverId}-another-profile`;
  expect(await events.store.head(changedSubject))
    .toBe(0);
  expect(test.store.creates).toBe(1);
}
it.each(['session', 'profile', 'configuration', 'removed', 'rejoined', 'disabled', 'policy'])(
  'refuses private consent recovery with changed %s', refusesChangedStart);

async function recoversConsentStart(failure: string) {
  const test = await consentStartFixture();
  const append = events.store.append.bind(events.store);
  async function loseReply(command: AppendCommand) {
    await append(command);
    return { status: 'unavailable' as const, cause: new Error(material) };
  }
  const fault = vi.spyOn(events.store, 'append');
  if (failure === 'lost-reply') {
    fault.mockImplementationOnce(loseReply);
    expect(await test.start()).toEqual({ status: 'unknown' });
  } else {
    await Promise.all([test.start(), test.start()]);
  }
  fault.mockClear();
  const original = await test.start();
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(Date.now() + 121_000);
  try {
    const recovered = await test.start();
    expect(recovered.status).toBe('started');
    expect(recovered).toEqual(original);
    expect(fault).not.toHaveBeenCalled();
    expect(await history(events.store, test.subject, 'test')).toHaveLength(1);
    expect(test.store.creates).toBe(1);
  } finally {
    clock.mockRestore();
    fault.mockRestore();
  }
}
it.each(['race', 'lost-reply'])(
  'recovers one private consent after %s beyond transport deduplication', recoversConsentStart);

async function checksAfterConsentWait(point: 'prepare' | 'read' | 'append' | 'readback',
  change: string) {
  const test = await consentStartFixture();
  async function changeNow() {
    if (change === 'failure') {
      throw new Error(material);
    }
    if (change === 'expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600_001);
      return;
    }
    await changeConsentAccess(test, change);
  }
  if (point === 'prepare') {
    const prepare = test.custody.prepareAttempt.bind(test.custody);
    async function delayedPrepare(...args: Parameters<typeof prepare>) {
      const result = await prepare(...args);
      await changeNow();
      return result;
    }
    test.custody.prepareAttempt = delayedPrepare;
  } else if (point === 'read') {
    const read = test.custody.readAttempt.bind(test.custody);
    let reads = 0;
    async function delayedRead(...args: Parameters<typeof read>) {
      const result = await read(...args);
      reads += 1;
      if (reads === 2) {
        await changeNow();
      }
      return result;
    }
    test.custody.readAttempt = delayedRead;
  } else if (point === 'append') {
    const append = events.store.append.bind(events.store);
    async function delayedAppend(command: AppendCommand) {
      vi.restoreAllMocks();
      await changeNow();
      return append(command);
    }
    vi.spyOn(events.store, 'append').mockImplementationOnce(delayedAppend);
  } else {
    const read = events.store.readStream.bind(events.store);
    async function* failedRead(subject: string, from?: number, deadline?: number) {
      if (subject === test.subject && (from ?? 0) > 1) {
        await changeNow();
      }
      yield* read(subject, from, deadline);
    }
    vi.spyOn(events.store, 'readStream').mockImplementation(failedRead);
  }
  try {
    expect(await test.start()).toEqual({ status: 'unknown' });
  } finally {
    vi.restoreAllMocks();
  }
  const rows = await history(events.store, test.subject, 'test');
  if (point === 'prepare' || point === 'append') {
    expect(rows).toHaveLength(0);
  }
  expect(JSON.stringify(rows)).not.toContain(material);
}
it.each(consentWaits)('refuses private consent after %s waits across %s', checksAfterConsentWait);

async function accessChangesDuringConfiguration(readNumber: number, change: string) {
  const test = await consentStartFixture();
  let reads = 0;
  async function delayedConfiguration() {
    reads += 1;
    if (reads === readNumber) {
      await changeConsentAccess(test, change);
    }
    return test.configuration;
  }
  test.loader.loadConfiguration = delayedConfiguration;
  expect(await test.start()).toEqual({ status: 'unknown' });
  const rows = await history(events.store, test.subject, 'test');
  expect(rows).toHaveLength(readNumber === 2 ? 0 : 1);
}
it.each(consentConfigurationWaits)(
  'rechecks private consent after configuration read %s across %s',
  accessChangesDuringConfiguration);

async function changesDuringFinalConsentMembershipRead(change: string) {
  const test = await consentStartFixture();
  const readAttempt = test.custody.readAttempt.bind(test.custody);
  let privateReads = 0;
  async function observePrivateRead(...args: Parameters<typeof readAttempt>) {
    const contents = await readAttempt(...args);
    privateReads += 1;
    return contents;
  }
  test.custody.readAttempt = observePrivateRead;
  const head = events.store.head.bind(events.store);
  let membershipReads = 0;
  let changed = false;
  async function delayedMembershipRead(subject?: string, deadline?: number) {
    const position = await head(subject, deadline);
    if (privateReads === 2 && subject === `member-${test.session.userId}`) {
      membershipReads += 1;
      // Let the last membership read return its old position after the dependency changes.
      if (membershipReads === 3) {
        await changeConsentAccess(test, change);
        changed = true;
      }
    }
    return position;
  }
  const fault = vi.spyOn(events.store, 'head').mockImplementation(delayedMembershipRead);
  try {
    const result = await test.start();
    expect(changed).toBe(true);
    expect(result).toEqual({ status: 'unknown' });
  } finally {
    fault.mockRestore();
  }
}
it.each(['policy', 'configuration', 'profile'])(
  'withholds private consent when %s changes during the final membership read',
  changesDuringFinalConsentMembershipRead);

async function unrelatedActivityDuringConsentConfiguration() {
  const test = await consentStartFixture();
  let reads = 0;
  async function delayedConfiguration() {
    reads += 1;
    if (reads === 3) {
      const memberId = 'unrelated-consent-member';
      const joined = envelope('test', `member-${memberId}`, 'member.joined', {
        memberId, role: 'member', email: `${memberId}@example.test`, displayName: memberId,
      });
      await events.seed([joined]);
    }
    return test.configuration;
  }
  test.loader.loadConfiguration = delayedConfiguration;
  expect((await test.start()).status).toBe('started');
  expect(await history(events.store, test.subject, 'test')).toHaveLength(1);
}
it('returns private consent after unrelated activity during the final configuration read',
  unrelatedActivityDuringConsentConfiguration);

async function refusesUnconfirmedConsentRecord() {
  const test = await consentStartFixture();
  const read = events.store.readStream.bind(events.store);
  async function* changedRead(subject: string, from?: number, deadline?: number) {
    for await (const row of read(subject, from, deadline)) {
      if (subject === test.subject && (from ?? 0) > 1) {
        row.event.commandId = 'different-reference';
      }
      yield row;
    }
  }
  const fault = vi.spyOn(events.store, 'readStream').mockImplementation(changedRead);
  try {
    expect(await test.start()).toEqual({ status: 'unknown' });
  } finally {
    fault.mockRestore();
  }
  const rows = await history(events.store, test.subject, 'test');
  expect(rows).toHaveLength(1);
  expect((await test.start()).status).toBe('started');
  expect(test.store.creates).toBe(1);
}
it('withholds the private consent URL when exact readback does not match',
  refusesUnconfirmedConsentRecord);

async function preparesPrivateConsent() {
  const store = await fixture();
  const input = oauthFixture();
  const before = Date.now();
  const first = await prepareOAuthAttempt(store.custody, input.context,
    input.configuration, input.rows);
  expect(first.status).toBe('prepared');
  if (first.status !== 'prepared') {
    throw new Error('Fixture preparation failed');
  }
  expect(first.stage.appendUntil).toBeGreaterThanOrEqual(before + 600_000);
  expect(first.stage.appendUntil).toBeLessThanOrEqual(Date.now() + 600_000);
  const privateData = JSON.parse(Buffer.from(store.secret.data.token, 'base64').toString()) as unknown;
  const material = z.strictObject({ state: z.string(), verifier: z.string(), nonce: z.string() })
    .parse(privateData);
  expect(material.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  expect(material.nonce).not.toBe(material.state);
  expect(material.nonce).not.toBe(material.verifier);
  expect(JSON.stringify(first)).not.toContain(material.nonce);
  expect(material.state).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  expect(material.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/u);
  expect(material.state).not.toBe(material.verifier);
  const hash = createHash('sha256');
  hash.update(material.verifier);
  expect(first.challenge).toBe(hash.digest('base64url'));
  expect(JSON.stringify(first)).not.toContain(material.state);
  expect(JSON.stringify(first)).not.toContain(material.verifier);
  expect(await prepareOAuthAttempt(store.restart(), input.context,
    input.configuration, input.rows)).toEqual(first);
  expect(store.creates).toBe(1);
}
it('prepares one private PKCE attempt and keeps its original expiry on retry', preparesPrivateConsent);

async function requestsReviewedScopes() {
  const store = await fixture();
  const input = oauthFixture(true);
  const prepared = await prepareOAuthAttempt(store.custody, input.context,
    input.configuration, input.rows);
  expect(prepared).toMatchObject({ status: 'prepared', requestedScopes: ['openid', 'read'] });
}
it('prepares OAuth scopes for enabled reviewed tools only', requestsReviewedScopes);

async function refusesChangedConsent(field: string) {
  const store = await fixture();
  const input = oauthFixture();
  const original = await prepareOAuthAttempt(store.custody, input.context,
    input.configuration, input.rows);
  expect(original.status).toBe('prepared');
  const changed: Record<string, unknown> = { ...input.configuration };
  changed[field] = 'https://changed.example.test/';
  if (field === 'protocolScopes') {
    changed[field] = ['offline_access'];
  }
  if (field === 'policyRevision') {
    changed[field] = 5;
  }
  if (field === 'endpointDigest') {
    changed[field] = 'c'.repeat(64);
  }
  expect(await prepareOAuthAttempt(store.restart(), input.context, changed, input.rows))
    .toEqual({ status: 'unknown' });
  expect(store.creates).toBe(1);
}
it.each(['issuer', 'redirectUri', 'consentEndpoint', 'clientId', 'protocolScopes',
  'policyRevision', 'endpointDigest', 'serverId', 'connectionId'])(
  'refuses changed OAuth configuration %s for the same operation', refusesChangedConsent);

async function refusesChangedSession() {
  const store = await fixture();
  const input = oauthFixture();
  await prepareOAuthAttempt(store.custody, input.context, input.configuration, input.rows);
  const changed = { ...input.context, sessionDigest: 'c'.repeat(64) };
  expect(await prepareOAuthAttempt(store.restart(), changed, input.configuration, input.rows))
    .toEqual({ status: 'unknown' });
  expect(store.creates).toBe(1);
}
it('refuses a changed OAuth session binding without replacing its private material',
  refusesChangedSession);

async function refusesUnsafeConsent(value: string) {
  for (const field of ['issuer', 'consentEndpoint', 'redirectUri']) {
    const store = await fixture();
    const input = oauthFixture();
    const configuration = { ...input.configuration, [field]: value };
    expect(await prepareOAuthAttempt(store.custody, input.context, configuration, input.rows))
      .toEqual({ status: 'unknown' });
    expect(store.creates).toBe(0);
  }
}
it.each(['http://example.test/', 'https://user:synthetic-canary@example.test/',
  'https://127.0.0.1/', 'https://example.test/#fragment', 'https://example.test/?state=canary',
  'https://example.test/../callback', 'https://example.test/\\callback'])(
  'refuses an unsafe OAuth destination %s before staging', refusesUnsafeConsent);

async function losesConsentReply(ambiguous: boolean) {
  const store = await fixture();
  const input = oauthFixture();
  if (ambiguous) {
    store.loseCreate();
  }
  store.failReads();
  expect(await prepareOAuthAttempt(store.custody, input.context, input.configuration, input.rows))
    .toEqual({ status: 'unknown' });
  const original = structuredClone(store.secret);
  store.restoreReads();
  const retry = await prepareOAuthAttempt(store.restart(), input.context,
    input.configuration, input.rows);
  expect(retry.status).toBe(ambiguous ? 'unknown' : 'prepared');
  expect(store.secret).toEqual(original);
  expect(store.creates).toBe(1);
}
it.each([false, true])('recovers OAuth replies only with a pinned identity (ambiguous: %s)',
  losesConsentReply);

async function refusesDamagedConsent(change: string) {
  const store = await fixture();
  const input = oauthFixture();
  const prepared = await prepareOAuthAttempt(store.custody, input.context,
    input.configuration, input.rows);
  if (prepared.status !== 'prepared') {
    throw new Error('Fixture preparation failed');
  }
  if (change === 'uid') {
    store.secret.metadata.uid = 'replacement';
  }
  if (change === 'version') {
    store.secret.metadata.resourceVersion = '2';
  }
  if (change === 'missing') {
    store.finishDeletion();
  }
  if (change === 'outage') {
    store.failReads();
  }
  if (change === 'material') {
    store.secret.data.token = Buffer.from(material).toString('base64');
  }
  expect(await store.restart().readAttempt(prepared.stage, prepared.identity)).toBeUndefined();
  expect(await prepareOAuthAttempt(store.restart(), input.context, input.configuration, input.rows))
    .toEqual({ status: 'unknown' });
  expect(store.creates).toBe(1);
  expect(store.deletes).toBe(0);
}
it.each(['uid', 'version', 'missing', 'outage', 'material'])(
  'keeps damaged OAuth custody unknown: %s', refusesDamagedConsent);

async function concurrentConsent() {
  const store = await fixture();
  const input = oauthFixture();
  const pending = [prepareOAuthAttempt(store.custody, input.context, input.configuration, input.rows),
    prepareOAuthAttempt(store.restart(), input.context, input.configuration, input.rows)];
  await Promise.all(pending);
  const first = await prepareOAuthAttempt(store.restart(), input.context,
    input.configuration, input.rows);
  expect(first.status).toBe('prepared');
  expect(await prepareOAuthAttempt(store.restart(), input.context, input.configuration, input.rows))
    .toEqual(first);
  expect(store.creates).toBe(1);
}
it('recovers concurrent OAuth preparation as one immutable attempt', concurrentConsent);

async function retainsConsentAlongsideBearer() {
  const test = await candidateFixture();
  await test.activate();
  const input = oauthFixture();
  input.context.siloId = test.input.siloId;
  input.context.profileId = test.input.profileId;
  for (const row of input.rows) {
    row.event.silo = test.input.siloId;
  }
  const prepared = await prepareOAuthAttempt(test.store.custody, input.context,
    input.configuration, input.rows);
  if (prepared.status !== 'prepared') {
    throw new Error('Fixture preparation failed');
  }
  expect(test.store.secrets.size).toBe(2);
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  const result = await reconcileConnectionStage(events.store, test.db,
    test.store.restart(), prepared.stage);
  expect(result).toEqual({ status: 'retained' });
  const rows = await history(events.store, test.subject, 'test');
  expect(rows).toHaveLength(1);
  expect(foldConnection(rows).status).toBe('saved_unverified');
  const changed = { ...prepared.stage, operationId: 'different-operation' };
  expect(await test.store.restart().readAttempt(changed, prepared.identity)).toBeUndefined();
  expect(await test.store.restart().readAttempt(test.input, prepared.identity)).toBeUndefined();
  expect(test.store.deletes).toBe(0);
}
it('retains pending OAuth custody beside the current bearer without changing its fold',
  retainsConsentAlongsideBearer);

async function loadsPrivateAttemptAfterRestart() {
  const store = await fixture();
  const input = oauthFixture();
  const config = { apiUrl: store.apiUrl, namespace: 'custody', journalDirectory: store.directory,
    currentKeyId: 'fixture', keys: { fixture: keyring.keys.fixture.toString('base64') } };
  const filename = `${store.directory}/configuration.json`;
  await writeFile(filename, JSON.stringify(config), { mode: 0o600 });
  const loaded = await connectionCustodyFromFile(filename);
  if (!loaded) {
    throw new Error('Fixture configuration failed');
  }
  const prepared = await prepareOAuthAttempt(loaded, input.context, input.configuration, input.rows);
  if (prepared.status !== 'prepared') {
    throw new Error('Fixture preparation failed');
  }
  const contents = await loaded.readAttempt(prepared.stage, prepared.identity);
  expect(contents).toBeDefined();
  const later = prepared.stage.appendUntil - 1;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
  try {
    expect(await store.restart().readAttempt(prepared.stage, prepared.identity)).toBe(contents);
    clock.mockReturnValue(prepared.stage.appendUntil);
    expect(await store.restart().readAttempt(prepared.stage, prepared.identity)).toBeUndefined();
    const pending = await reconcileConnectionStage(events.store, pgDb(storage.queue), loaded,
      prepared.stage);
    expect(pending).toEqual({ status: 'retained' });
    expect(store.secrets.size).toBe(1);
  } finally {
    clock.mockRestore();
  }
  const filenames = await readdir(store.directory);
  for (const name of filenames) {
    expect(await readFile(`${store.directory}/${name}`, 'utf8')).not.toContain(contents!);
  }
}
it('loads OAuth custody from its private path and retains expired attempts without releasing them',
  loadsPrivateAttemptAfterRestart);

async function refusesAttemptExpiringDuringRecovery(operation: 'readAttempt' | 'prepareAttempt',
  expireOnRead: number) {
  const store = await fixture();
  const input = oauthFixture();
  const prepared = await prepareOAuthAttempt(store.custody, input.context,
    input.configuration, input.rows);
  if (prepared.status !== 'prepared') {
    throw new Error('Fixture preparation failed');
  }
  const original = structuredClone(store.secret);
  const appendUntil = prepared.stage.appendUntil;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(appendUntil - 1);
  let reads = 0;
  function expireDuringRead() {
    reads += 1;
    if (reads === expireOnRead) {
      clock.mockReturnValue(appendUntil + 1);
    }
  }
  function refuseNewMaterial(): string {
    throw new Error('Retry must retain the original material');
  }
  store.onRead(expireDuringRead);
  try {
    const restarted = store.restart();
    if (operation === 'readAttempt') {
      const contents = await restarted.readAttempt(prepared.stage, prepared.identity);
      expect(contents).toBeUndefined();
    } else {
      const result = await restarted.prepareAttempt(prepared.stage, refuseNewMaterial);
      expect(result).toEqual({ status: 'unknown' });
    }
    expect(Date.now()).toBe(appendUntil + 1);
    expect(store.secret).toEqual(original);
    expect(store.creates).toBe(1);
  } finally {
    clock.mockRestore();
  }
}
it.each([
  ['readAttempt', 1], ['readAttempt', 2],
  ['prepareAttempt', 2], ['prepareAttempt', 3],
] as const)('refuses OAuth %s when custody read %s crosses expiry',
  refusesAttemptExpiringDuringRecovery);

async function refusesAttemptExpiringAfterRead() {
  const store = await fixture();
  const input = oauthFixture();
  const prepared = await prepareOAuthAttempt(store.custody, input.context,
    input.configuration, input.rows);
  if (prepared.status !== 'prepared') {
    throw new Error('Fixture preparation failed');
  }
  const original = structuredClone(store.secret);
  const expectedContents = Buffer.from(original.data.token, 'base64').toString('utf8');
  const appendUntil = prepared.stage.appendUntil;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(appendUntil - 1);
  const restarted = store.restart();
  const readAttempt = restarted.readAttempt.bind(restarted);
  let returnedContents: string | undefined;
  async function expireAfterRead(...args: Parameters<typeof readAttempt>) {
    returnedContents = await readAttempt(...args);
    // Cross expiry only after the real reader has returned valid private material.
    clock.mockReturnValue(appendUntil + 1);
    return returnedContents;
  }
  function refuseNewMaterial(): string {
    throw new Error('Retry must retain the original material');
  }
  const reader = vi.spyOn(restarted, 'readAttempt').mockImplementation(expireAfterRead);
  try {
    const result = await restarted.prepareAttempt(prepared.stage, refuseNewMaterial);
    expect(returnedContents).toBe(expectedContents);
    expect(Date.now()).toBe(appendUntil + 1);
    expect(result).toEqual({ status: 'unknown' });
    expect(store.secret).toEqual(original);
    expect(store.creates).toBe(1);
    expect(store.deletes).toBe(0);
  } finally {
    reader.mockRestore();
    clock.mockRestore();
  }
}
it('refuses OAuth preparation when expiry passes after readAttempt returns valid contents',
  refusesAttemptExpiringAfterRead);


async function refusesUnrecordedCreate(replace: boolean) {
  const store = await fixture();
  store.loseCreate();
  store.failReads();
  expect(await store.custody.stage(stage, material)).toEqual({ status: 'unknown' });
  const filenames = await readdir(store.directory);
  expect(filenames.length).toBeGreaterThan(0);
  for (const filename of filenames) {
    const record = await readFile(`${store.directory}/${filename}`, 'utf8');
    expect(record.includes('"uid"')).toBe(false);
    expect(record.includes(material)).toBe(false);
  }
  const original = structuredClone(store.secret);
  if (replace) {
    store.secret.metadata.uid = 'uid-replacement';
    const expectedReplacement = structuredClone(original);
    expectedReplacement.metadata.uid = 'uid-replacement';
    expect(store.secret).toEqual(expectedReplacement);
  }
  store.restoreReads();
  expect(await store.restart().recover(stage)).toEqual({ status: 'conflict' });
  expect(await store.restart().stage(stage, material)).toEqual({ status: 'conflict' });
  expect(await store.restart().remove(stage)).toEqual({ status: 'conflict' });
  expect(await readdir(store.directory)).toEqual(filenames);
  expect(store.creates).toBe(1);
  expect(store.deletes).toBe(0);
}
it.each([false, true])(
  'refuses an unrecorded create identity after a lost reply (replacement: %s)',
  refusesUnrecordedCreate,
);

async function refusesImmediateLostCreate() {
  const store = await fixture();
  store.loseCreate();
  expect(await store.custody.stage(stage, material)).toEqual({ status: 'conflict' });
  expect(await store.restart().recover(stage)).toEqual({ status: 'conflict' });
  expect(store.creates).toBe(1);
  const recoveredFiles = await readdir(store.directory);
  for (const filename of recoveredFiles) {
    const record = await readFile(`${store.directory}/${filename}`, 'utf8');
    expect(record.includes('"uid"')).toBe(false);
  }
}
it('refuses to pin the first Secret read after a lost create reply', refusesImmediateLostCreate);


async function refusesSecondCreate() {
  const store = await fixture();
  store.loseCreate();
  store.failReads();
  expect(await store.custody.stage(stage, material)).toEqual({ status: 'unknown' });
  store.finishDeletion();
  store.restoreReads();
  expect(await store.restart().stage(stage, material)).toEqual({ status: 'unknown' });
  expect(store.creates).toBe(1);
  expect(store.deletes).toBe(0);
}
it('never creates again when an unrecorded original has disappeared', refusesSecondCreate);


async function recoversIndependentIdentity() {
  const store = await fixture();
  store.loseCreate();
  store.failReads();
  expect(await store.custody.stage(stage, material)).toEqual({ status: 'unknown' });
  const identity = { reference: store.secret.metadata.name, uid: 'uid-original',
    resourceVersion: '1' };
  store.restoreReads();
  const expectedRecovery = { status: 'recovered', identity };
  expect(await store.restart().recover(stage, identity)).toEqual(expectedRecovery);
  expect(await store.restart().recover(stage)).toEqual(expectedRecovery);
  expect(store.creates).toBe(1);
}
it('recovers with an independently supplied exact identity', recoversIndependentIdentity);

const identityFields = ['reference', 'uid', 'resourceVersion'] as const;
async function refusesExpectedIdentity(field: (typeof identityFields)[number]) {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  if (!saved.identity) {
    throw new Error('Fixture identity missing');
  }
  const changed = { ...saved.identity, [field]: 'changed' };
  expect(await store.restart().recover(stage, changed)).toEqual({ status: 'conflict' });
  expect(await store.restart().remove(stage, changed)).toEqual({ status: 'conflict' });
  expect(store.deletes).toBe(0);
}
it.each(identityFields)('refuses a different caller-supplied %s', refusesExpectedIdentity);

const bindings = ['siloId', 'userId', 'serverId', 'connectionId', 'profileId',
  'purpose', 'endpointDigest', 'operationId', 'expectedSequence', 'appendUntil'] as const;
async function refusesBinding(field: (typeof bindings)[number]) {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  // Change the stored binding, including the bindings used to choose a Secret name.
  const key = `opencrane.ai/${field}`;
  if (field in stage && field !== 'endpointDigest' && field !== 'operationId'
      && field !== 'expectedSequence' && field !== 'appendUntil') {
    store.secret.metadata.labels[key] = 'wrong';
  } else {
    store.secret.metadata.annotations[key] = 'wrong';
  }
  expect((await store.custody.recover(stage, saved.identity)).status).toBe('conflict');
  expect((await store.custody.remove(stage, saved.identity)).status).toBe('conflict');
  expect(store.deletes).toBe(0);
}
it.each(bindings)('refuses a changed %s binding', refusesBinding);

async function refusesMaterial() {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  expect((await store.custody.stage(stage, 'synthetic-other')).status).toBe('conflict');
  store.secret.data.token = Buffer.from('synthetic-other').toString('base64');
  expect((await store.custody.recover(stage, saved.identity)).status).toBe('conflict');
  expect((await store.custody.remove(stage, saved.identity)).status).toBe('conflict');
  expect(store.deletes).toBe(0);
}
it('refuses different supplied or stored material', refusesMaterial);

async function refusesIdentity(field: 'uid' | 'resourceVersion' | 'namespace') {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  store.secret.metadata[field] = 'changed';
  expect((await store.restart().recover(stage)).status).toBe('conflict');
  expect((await store.custody.stage(stage, material, saved.identity)).status).toBe('conflict');
  expect((await store.custody.remove(stage, saved.identity)).status).toBe('conflict');
  expect(store.deletes).toBe(0);
}
it.each(['uid', 'resourceVersion', 'namespace'] as const)(
  'refuses a recreated or changed %s', refusesIdentity);

async function deletesExactly() {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  expect((await store.custody.remove(stage)).status).toBe('conflict');
  expect((await store.custody.remove(stage, saved.identity)).status).toBe('deleted');
  expect(store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
  expect(store.deletes).toBe(1);
}
it('requires an exact identity and sends both deletion preconditions', deletesExactly);


async function retainsFinalisedSecret() {
  const store = await fixture();
  store.retainWithFinaliser();
  const saved = await store.custody.stage(stage, material);
  expect(saved.status).toBe('staged');
  expect(await store.custody.remove(stage, saved.identity)).toEqual({ status: 'unknown' });
  expect(store.secret.data.token).toBe(Buffer.from(material).toString('base64'));
  expect(store.secret.metadata.deletionTimestamp).toBe('2026-10-10T00:00:00Z');
  expect(store.secret.metadata.resourceVersion).toBe('2');
  expect(store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
  expect(store.deletes).toBe(1);
  expect(await store.restart().remove(stage, saved.identity)).toEqual({ status: 'unknown' });
  expect(store.deletes).toBe(1);
  store.finishDeletion();
  expect(await store.restart().remove(stage, saved.identity)).toEqual({ status: 'deleted' });
  expect(store.deletes).toBe(1);
}
it('keeps deletion unresolved until a finalised Secret is absent', retainsFinalisedSecret);


async function requiresRemovalRead() {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  store.failRemovalRead();
  expect(await store.custody.remove(stage, saved.identity)).toEqual({ status: 'unknown' });
  expect(await store.restart().remove(stage, saved.identity)).toEqual({ status: 'unknown' });
  expect(store.deletes).toBe(1);
  store.restoreReads();
  expect(await store.restart().remove(stage, saved.identity)).toEqual({ status: 'deleted' });
  expect(store.deletes).toBe(1);
}
it('waits for an absence read after DELETE succeeds but the read fails', requiresRemovalRead);


async function refusesChangedDeletionIdentity(field: (typeof identityFields)[number]) {
  const store = await fixture();
  store.retainWithFinaliser();
  const saved = await store.custody.stage(stage, material);
  if (!saved.identity) {
    throw new Error('Fixture identity missing');
  }
  expect(await store.custody.remove(stage, saved.identity)).toEqual({ status: 'unknown' });
  const changed = { ...saved.identity, [field]: 'changed' };
  expect(await store.restart().remove(stage, changed)).toEqual({ status: 'conflict' });
  const changedOperation = { ...stage, operationId: 'operation-other' };
  expect(await store.restart().remove(changedOperation, saved.identity)).toEqual({
    status: 'conflict',
  });
  expect(store.deletes).toBe(1);
  expect(store.secret.data.token).toBe(Buffer.from(material).toString('base64'));
}
it.each(identityFields)(
  'refuses a different %s when checking a pending deletion', refusesChangedDeletionIdentity,
);

async function retainsDeletionRace() {
  const store = await fixture();
  const saved = await store.custody.stage(stage, material);
  store.changeOnDelete();
  expect((await store.custody.remove(stage, saved.identity)).status).toBe('conflict');
  expect(store.deletes).toBe(0);
  expect(store.secret.metadata.resourceVersion).toBe('2');
}
it('retains material when deletion races a changed version', retainsDeletionRace);

async function sanitisesFailure() {
  const store = await fixture();
  await store.custody.stage(stage, material);
  store.fail();
  const result = await store.custody.recover(stage);
  expect(result).toEqual({ status: 'unknown' });
  expect(JSON.stringify(result).includes(material)).toBe(false);
  expect(store.deletes).toBe(0);
}
it('returns safe unknown status on an upstream failure and retains material', sanitisesFailure);

async function refusesMissingPreparation() {
  const store = await fixture();
  expect(await store.custody.recover(stage)).toEqual({ status: 'conflict' });
  expect(store.creates).toBe(0);
  expect(store.deletes).toBe(0);
}
it('refuses recovery without a prepared operation', refusesMissingPreparation);
beforeAll(startReconciliation, 120_000);
afterAll(stopReconciliation);

async function candidateFixture(appendUntil = stage.appendUntil,
  expectedSequence = 0, generation = 1) {
  const store = await fixture();
  const candidateNumber = nextCandidate();
  const input = { ...stage, siloId: 'test', profileId: `candidate-${candidateNumber}`,
    operationId: `operation-${candidateNumber}`, appendUntil, expectedSequence, generation };
  const subject = `connection-${input.userId}-${input.serverId}-${input.profileId}`;
  const saved = await store.custody.stage(input, material);
  const db = waitingCleanupDatabase(pgDb(storage.queue));
  async function reconcile() {
    return reconcileConnectionStage(events.store, db, store.restart(), input);
  }
  async function invalidate() {
    const data = { userId: input.userId, serverId: input.serverId,
      profile: input.profileId, revokedBy: input.userId };
    const event = envelope('test', subject, 'connection.revoked', data);
    await events.seed([event]);
  }
  async function activate() {
    const identity = saved.identity!;
    const activation = { connectionId: input.connectionId, ownerKind: 'personal',
      purpose: 'personal', generation: 1, uid: identity.uid,
      resourceVersion: identity.resourceVersion, endpointDigest: input.endpointDigest,
      operationId: input.operationId, changedBy: input.userId, expectedSequence: 0,
      appendUntil: input.appendUntil, reason: 'bearer_create' };
    const data = { userId: input.userId, serverId: input.serverId, profile: input.profileId,
      secretRef: `secret:${identity.reference}`, activation };
    const event = envelope('test', subject, 'connection.created', data, input.operationId);
    event.principal = { kind: 'human', id: input.userId };
    await events.seed([event]);
  }
  return { store, input, subject, db, reconcile, invalidate, activate };
}
async function closesUnknownAppend() {
  const test = await candidateFixture();
  const append = vi.spyOn(events.store, 'append');
  try {
    expect(await test.reconcile()).toEqual({ status: 'deleted' });
    expect(append).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      expectedSequence: test.input.expectedSequence,
    }));
    expect(await test.reconcile()).toEqual({ status: 'retained' });
    expect(append).toHaveBeenCalledTimes(1);
  } finally {
    append.mockRestore();
  }
  const rows = await history(events.store, test.subject, 'test');
  expect(rows).toHaveLength(1);
  const hash = createHash('sha256');
  hash.update(JSON.stringify(['test', test.subject, 'connection.operation_closed',
    test.input.operationId]));
  expect(rows[0]!.event).toMatchObject({ id: hash.digest('hex'),
    type: 'connection.operation_closed', principal: { kind: 'system', id: 'models' },
    data: { userId: test.input.userId, serverId: test.input.serverId,
      profile: test.input.profileId, operationId: test.input.operationId, generation: 1,
      expectedSequence: 0, appendUntil: test.input.appendUntil, reason: 'append_deadline_passed' },
  });
  expect(test.store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
  expect(test.store.deletes).toBe(1);
  expect(JSON.stringify(rows)).not.toContain(material);
}
it('closes an expired idle stage conditionally and deletes its exact identity once',
  closesUnknownAppend);

async function closesExpiredRotationWithoutLaterEvent() {
  const test = await candidateFixture(stage.appendUntil, await events.store.head() + 1, 2);
  const previousOperationId = `previous-${test.input.operationId}`;
  const previousStore = await fixture();
  const previousStage = { ...test.input, generation: 1, expectedSequence: 0,
    operationId: previousOperationId };
  const previousSaved = await previousStore.custody.stage(previousStage, material);
  const previousReference = `secret:${previousSaved.identity!.reference}`;
  const previousActivation = {
    connectionId: test.input.connectionId, ownerKind: 'personal', purpose: 'personal',
    generation: 1, uid: previousSaved.identity!.uid,
    resourceVersion: previousSaved.identity!.resourceVersion,
    endpointDigest: test.input.endpointDigest, operationId: previousOperationId,
    changedBy: test.input.userId, expectedSequence: 0,
    appendUntil: test.input.appendUntil, reason: 'bearer_create',
  };
  const previousData = {
    userId: test.input.userId, serverId: test.input.serverId, profile: test.input.profileId,
    secretRef: previousReference, activation: previousActivation,
  };
  const previousEvent = envelope('test', test.subject, 'connection.created', previousData,
    previousOperationId);
  previousEvent.principal = { kind: 'human', id: test.input.userId };
  await events.seed([previousEvent]);

  const rows = await history(events.store, test.subject, 'test');
  const savedProfile = foldConnection(rows);
  const custody = test.store.restart();
  const removal = vi.spyOn(custody, 'remove');
  const recovered = await custody.recover(test.input);
  expect(savedProfile.status).toBe('saved_unverified');
  expect(savedProfile.sequence).toBe(test.input.expectedSequence);
  expect(savedProfile.data?.secretRef).not.toBe(`secret:${recovered.identity?.reference}`);
  expect(test.input.appendUntil).toBeLessThan(Date.now());

  const result = await reconcileConnectionStage(events.store, test.db, custody, test.input);
  expect(result).toEqual({ status: 'deleted' });
  expect(removal).toHaveBeenCalledExactlyOnceWith(test.input, recovered.identity);
  const closedRows = await history(events.store, test.subject, 'test');
  expect(closedRows).toHaveLength(2);
  expect(foldConnection(closedRows)).toMatchObject({ status: 'saved_unverified',
    data: savedProfile.data, sequence: closedRows[1]!.sequence });
  expect(test.store.deletes).toBe(1);
  expect(await reconcileConnectionStage(events.store, test.db,
    previousStore.restart(), previousStage)).toEqual({ status: 'retained' });
  expect(previousStore.deletes).toBe(0);
  expect(await previousStore.custody.recover(previousStage)).toMatchObject({ status: 'recovered' });
  const provider = vi.spyOn(globalThis, 'fetch');
  const release = vi.spyOn(events.store, 'append');
  const recovery = vi.spyOn(custody, 'recover');
  removal.mockClear();
  try {
    foldConnection(closedRows);
    expect(provider).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(recovery).not.toHaveBeenCalled();
    expect(removal).not.toHaveBeenCalled();
  } finally {
    provider.mockRestore();
    release.mockRestore();
  }
}
it('closes an expired rotation and preserves the current generation and reference',
  closesExpiredRotationWithoutLaterEvent);

async function keepsCurrentAndReplay() {
  const test = await candidateFixture();
  await test.activate();
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  const rows = await history(events.store, test.subject, 'test');
  const recovery = vi.spyOn(test.store.custody, 'recover');
  const removal = vi.spyOn(test.store.custody, 'remove');
  const enumeration = vi.spyOn(test.store.custody, 'candidates');
  const provider = vi.spyOn(globalThis, 'fetch');
  const append = vi.spyOn(events.store, 'append');
  const replayed = foldConnection(rows);
  expect(enumeration).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
  expect(append).not.toHaveBeenCalled();
  provider.mockRestore();
  append.mockRestore();
  expect(replayed.status).toBe('saved_unverified');
  expect(recovery).not.toHaveBeenCalled();
  expect(removal).not.toHaveBeenCalled();
  expect(test.store.deletes).toBe(0);
  expect(JSON.stringify({ rows, replayed })).not.toContain(material);
}
it('retains the current reference and replays without custody work or release', keepsCurrentAndReplay);

async function deletesProvenOrphan() {
  const test = await candidateFixture();
  await test.invalidate();
  expect(await test.reconcile()).toEqual({ status: 'deleted' });
  expect(test.store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
  expect(test.store.deletes).toBe(1);
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  expect(test.store.deletes).toBe(1);
}
it('deletes a proven orphan using its original UID and version exactly once', deletesProvenOrphan);

async function keepsDeleteConflict(field: 'uid' | 'resourceVersion' | 'during-delete') {
  const test = await candidateFixture();
  await test.invalidate();
  if (field === 'during-delete') {
    test.store.changeOnDelete();
  } else {
    test.store.secret.metadata[field] = 'changed';
  }
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  expect(test.store.secret).toBeDefined();
  expect(test.store.deletes).toBe(0);
}
it.each(['uid', 'resourceVersion', 'during-delete'] as const)(
  'retains and stops after an exact deletion conflict: %s', keepsDeleteConflict);

async function keepsFailedReconciliation(failure: 'custody' | 'history' | 'lock') {
  const test = await candidateFixture();
  await test.invalidate();
  const faults = [];
  function fail(): Promise<never> {
    return Promise.reject(new Error(material));
  }
  function failHistory(): never {
    throw new Error(material);
  }
  if (failure === 'custody') {
    test.store.failReads();
  } else if (failure === 'history') {
    const fault = vi.spyOn(events.store, 'readStream');
    fault.mockImplementation(failHistory);
    faults.push(fault);
  } else {
    const fault = vi.spyOn(test.db, 'lock');
    fault.mockImplementation(fail);
    faults.push(fault);
  }
  try {
    expect(await test.reconcile()).toEqual({ status: 'retained' });
    expect(test.store.secret).toBeDefined();
    expect(test.store.deletes).toBe(0);
  } finally {
    for (const fault of faults) {
      fault.mockRestore();
    }
  }
}
it.each(['custody', 'history', 'lock'] as const)(
  'retains material and returns no dependency error when %s fails', keepsFailedReconciliation);

async function rechecksUnderCoordination() {
  const test = await candidateFixture();
  const lock = test.db.lock!.bind(test.db);
  const readStream = events.store.readStream.bind(events.store);
  let held = false;
  const reads: boolean[] = [];
  function observeRead(...parameters: Parameters<typeof readStream>) {
    reads.push(held);
    return readStream(...parameters);
  }
  async function lockAfterActivation<Result>(name: string,
    work: (db: Db) => Promise<Result>): Promise<Result> {
    await test.activate();
    async function execute(db: Db) {
      held = true;
      try {
        return await work(db);
      } finally {
        held = false;
      }
    }
    return lock(name, execute);
  }
  test.db.lock = lockAfterActivation;
  const reading = vi.spyOn(events.store, 'readStream');
  reading.mockImplementation(observeRead);
  try {
    expect(await test.reconcile()).toEqual({ status: 'retained' });
    expect(reads).toEqual([true]);
    expect(test.store.deletes).toBe(0);
  } finally {
    reading.mockRestore();
  }
}
it('reads the current reference again after acquiring cleanup coordination', rechecksUnderCoordination);

async function excludesConcurrentStage() {
  const database = pgDb(storage.queue);
  const test = await candidateFixture();
  await test.invalidate();
  async function stageInProgress() {
    const result = await reconcileConnectionStage(events.store, database,
      test.store.restart(), test.input);
    expect(result).toEqual({ status: 'retained' });
    expect(test.store.deletes).toBe(0);
  }
  await withConnectionStage(test.db, test.input, stageInProgress);
  expect(await test.reconcile()).toEqual({ status: 'deleted' });
}
it('keeps material while another worker holds staging coordination', excludesConcurrentStage);

async function keepsUnexpiredStage(laterEvent: boolean) {
  const test = await candidateFixture(Date.now() + 60_000);
  if (laterEvent) {
    await test.invalidate();
  }
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  expect(test.store.deletes).toBe(0);
}
it.each([false, true])('keeps an unexpired stage (later event: %s)', keepsUnexpiredStage);

async function refusesUnconfirmedClosure(outcome: 'conflict' | 'unavailable' | 'throw' | 'lost' | 'unconfirmed') {
  const test = await candidateFixture();
  const append = events.store.append.bind(events.store);
  async function failClosure(command: AppendCommand) {
    if (outcome === 'throw') {
      throw new Error(material);
    }
    if (outcome === 'unconfirmed') {
      return { status: 'appended' as const, sequence: 1 };
    }
    if (outcome === 'lost') {
      await append(command);
    }
    if (outcome === 'conflict') {
      return { status: 'conflict' as const };
    }
    return { status: 'unavailable' as const, cause: new Error(material) };
  }
  const fault = vi.spyOn(events.store, 'append');
  fault.mockImplementationOnce(failClosure);
  const custody = test.store.restart();
  const remove = vi.spyOn(custody, 'remove');
  try {
    expect(await reconcileConnectionStage(events.store, test.db, custody, test.input))
      .toEqual({ status: 'retained' });
    expect(fault).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
    expect(test.store.secret).toBeDefined();
    if (outcome === 'lost') {
      expect(await test.reconcile()).toEqual({ status: 'deleted' });
      expect(fault).toHaveBeenCalledTimes(1);
      expect(await history(events.store, test.subject, 'test')).toHaveLength(1);
    }
  } finally {
    fault.mockRestore();
  }
}
it.each(['conflict', 'unavailable', 'throw', 'lost', 'unconfirmed'] as const)(
  'retains material on closure %s and recovers a lost reply without another append',
  refusesUnconfirmedClosure);

async function refusesChangedPrivateRecord(field: 'expectedSequence' | 'appendUntil') {
  const test = await candidateFixture();
  const changed = { ...test.input, [field]: test.input[field] + 1 };
  const append = vi.spyOn(events.store, 'append');
  try {
    expect(await reconcileConnectionStage(events.store, test.db, test.store.restart(), changed))
      .toEqual({ status: 'retained' });
    expect(append).not.toHaveBeenCalled();
    expect(test.store.deletes).toBe(0);
  } finally {
    append.mockRestore();
  }
}
it.each(['expectedSequence', 'appendUntil'] as const)(
  'refuses closure when %s differs from the private record', refusesChangedPrivateRecord);

async function keepsEarlierPosition() {
  const test = await candidateFixture(stage.appendUntil, await events.store.head() + 5);
  await test.activate();
  // Keep a valid saved profile with a different reference below the stage's expected position.
  const rows = await history(events.store, test.subject, 'test');
  const changed = structuredClone(rows);
  const profileFields = z.object({ secretRef: z.string() });
  const dataSchema = profileFields.catchall(savedEventFields.valueType);
  const data = dataSchema.parse(changed[0]!.event.data);
  data.secretRef = 'secret:another';
  changed[0]!.event.data = data;
  async function* earlierHistory() {
    yield* await Promise.resolve(changed);
  }
  const read = vi.spyOn(events.store, 'readStream');
  read.mockImplementation(earlierHistory);
  try {
    expect(await test.reconcile()).toEqual({ status: 'retained' });
    expect(test.store.deletes).toBe(0);
  } finally {
    read.mockRestore();
  }
}
it('retains a candidate when history has not reached its expected position', keepsEarlierPosition);

async function refusesInvalidClosureCandidate() {
  const test = await candidateFixture(stage.appendUntil, 0, 2);
  const append = vi.spyOn(events.store, 'append');
  try {
    expect(await test.reconcile()).toEqual({ status: 'retained' });
    expect(append).not.toHaveBeenCalled();
    expect(test.store.deletes).toBe(0);
  } finally {
    append.mockRestore();
  }
}
it('refuses to close a generation that does not follow the saved profile',
  refusesInvalidClosureCandidate);

async function keepsInvalidClosureProof() {
  const test = await candidateFixture();
  const data = { userId: test.input.userId, serverId: test.input.serverId,
    profile: test.input.profileId, operationId: test.input.operationId, generation: 2,
    expectedSequence: 0, appendUntil: test.input.appendUntil, reason: 'append_deadline_passed' };
  const event = envelope('test', test.subject, 'connection.operation_closed', data);
  await events.seed([event]);
  expect(await test.reconcile()).toEqual({ status: 'retained' });
  expect(test.store.deletes).toBe(0);
}
it('retains material after an invalid saved closure', keepsInvalidClosureProof);


async function scan(test: Awaited<ReturnType<typeof candidateFixture>>, continuation?: string) {
  return reconcileConnectionPage(events.store, test.db, test.store.restart(), 'test', continuation);
}
async function forgetJournal(test: Awaited<ReturnType<typeof candidateFixture>>) {
  await rm(test.store.directory, { recursive: true, force: true });
}
async function scanUncertainThenLateSave() {
  const test = await candidateFixture(Date.now() + 60_000);
  expect(await scan(test)).toMatchObject({ status: 'scanned', examined: 1, deleted: 0 });
  await test.activate();
  await forgetJournal(test);
  expect(await scan(test)).toMatchObject({ examined: 1, deleted: 0 });
  expect(await test.store.restart().recover(test.input)).toMatchObject({ status: 'recovered' });
  expect(test.store.deletes).toBe(0);
}
it('enumerates an uncertain stage after restart and keeps its late saved reference',
  scanUncertainThenLateSave);

async function scanRevokedAfterJournalLoss() {
  const test = await candidateFixture();
  await test.activate();
  await test.invalidate();
  await forgetJournal(test);
  expect(await scan(test)).toMatchObject({ examined: 1, deleted: 1 });
  expect(test.store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
  expect(await scan(test)).toMatchObject({ examined: 0, deleted: 0 });
  expect(test.store.deletes).toBe(1);
}
it('rebuilds missing journal records from saved identity and deletes a revoked generation once',
  scanRevokedAfterJournalLoss);

async function scanRotationAfterJournalLoss() {
  const test = await candidateFixture();
  await test.activate();
  const rows = await history(events.store, test.subject, 'test');
  const previous = foldConnection(rows).data!;
  const replacement = { ...test.input, generation: 2, operationId: 'replacement',
    expectedSequence: rows[0]!.sequence };
  const saved = await test.store.custody.stage(replacement, material);
  const activation = { ...previous.activation, generation: 2, operationId: 'replacement',
    expectedSequence: rows[0]!.sequence, reason: 'bearer_rotation' };
  const data = { ...previous, secretRef: `secret:${saved.identity!.reference}`, activation };
  const event = envelope('test', test.subject, 'connection.refreshed', data, 'replacement');
  event.principal = { kind: 'human', id: test.input.userId };
  await events.seed([event]);
  await forgetJournal(test);
  expect(await scan(test)).toMatchObject({ examined: 2, deleted: 1 });
  expect(await test.store.restart().recover(replacement)).toMatchObject({ status: 'recovered' });
  expect(test.store.secrets.size).toBe(1);
}
it('enumerates after rotation and restart and deletes only the superseded exact generation',
  scanRotationAfterJournalLoss);

async function scanFailure(failure: string) {
  const test = await candidateFixture();
  await test.activate();
  await test.invalidate();
  const faults = [];
  function fail(): never {
    throw new Error(material);
  }
  if (failure === 'uid' || failure === 'resourceVersion') {
    await forgetJournal(test);
    test.store.secret.metadata[failure] = 'changed';
  } else if (failure === 'journal-write') {
    await forgetJournal(test);
    await writeFile(test.store.directory, material);
  } else if (failure === 'journal') {
    const files = await readdir(test.store.directory);
    for (const file of files) {
      await writeFile(`${test.store.directory}/${file}`, '{}');
    }
  } else if (failure === 'list') {
    test.store.failReads();
  } else if (failure === 'read') {
    const custody = test.store.restart();
    const candidates = custody.candidates.bind(custody);
    async function failAfterList(continuation?: string) {
      const page = await candidates(continuation);
      test.store.failReads();
      return page;
    }
    vi.spyOn(custody, 'candidates').mockImplementation(failAfterList);
    expect(await reconcileConnectionPage(events.store, test.db, custody, 'test'))
      .toMatchObject({ deleted: 0 });
    expect(test.store.deletes).toBe(0);
    return;
  } else {
    const fault = failure === 'store'
      ? vi.spyOn(events.store, 'readStream') : vi.spyOn(test.db, 'lock');
    fault.mockImplementation(fail);
    faults.push(fault);
  }
  try {
    const result = await scan(test);
    expect(JSON.stringify(result)).not.toContain(material);
    expect(test.store.deletes).toBe(0);
    expect(test.store.secrets.size).toBe(1);
  } finally {
    for (const fault of faults) {
      fault.mockRestore();
    }
  }
}
it.each(['uid', 'resourceVersion', 'journal', 'journal-write', 'list', 'read', 'store', 'lock'])(
  'retains enumerated material when %s fails', scanFailure);

async function scanPages() {
  const test = await candidateFixture();
  for (let index = 1; index < 53; index += 1) {
    const candidate = { ...test.input, profileId: `page-${index}`,
      operationId: `page-${index}` };
    await test.store.custody.stage(candidate, material);
  }
  let continuation: string | undefined;
  let examined = 0;
  let deleted = 0;
  do {
    const result = await scan(test, continuation);
    if (result.status !== 'scanned') {
      throw new Error('Fixture scan failed');
    }
    examined += result.examined;
    deleted += result.deleted;
    continuation = result.continuation;
  } while (continuation);
  expect(examined).toBe(53);
  expect(deleted).toBe(53);
  expect(test.store.pages).toEqual([25, 25, 3]);
  expect(test.store.secrets.size).toBe(0);
}
it('advances bounded pages across many candidates while deleting earlier pages', scanPages);

async function scanPastDamagedCandidate(damage: string) {
  const test = await candidateFixture();
  for (let generation = 2; generation <= 53; generation += 1) {
    const candidate = { ...test.input, generation, operationId: `generation-${generation}` };
    expect(await test.store.custody.stage(candidate, material)).toMatchObject({ status: 'staged' });
  }
  await test.invalidate();
  const names = [...test.store.secrets.keys()];
  names.sort();
  const damagedName = names[0]!;
  const damaged = test.store.secrets.get(damagedName)!;
  if (damage === 'object') {
    damaged.metadata.uid = '';
  } else {
    damaged.metadata.annotations['opencrane.ai/stage'] = '{';
  }
  const original = structuredClone(damaged);
  for (let pass = 0; pass < 2; pass += 1) {
    let continuation: string | undefined;
    let deleted = 0;
    let examined = 0;
    do {
      const result = await scan(test, continuation);
      expect(result.status).toBe('scanned');
      if (result.status !== 'scanned') {
        throw new Error('Fixture scan failed');
      }
      examined += result.examined;
      deleted += result.deleted;
      continuation = result.continuation;
    } while (continuation);
    const expectedCount = pass === 0 ? 52 : 0;
    expect(examined).toBe(expectedCount);
    expect(deleted).toBe(expectedCount);
    expect(test.store.secrets.size).toBe(1);
    expect(test.store.secrets.get(damagedName)).toEqual(original);
  }
  expect(test.store.pages).toEqual([25, 25, 3, 1]);
  expect(test.store.deletes).toBe(52);
  const rows = await history(events.store, test.subject, 'test');
  expect(foldConnection(rows).status).toBe('unavailable');
  expect(rows).toHaveLength(1);
}
it.each(['object', 'annotation'])(
  'scans past a damaged first %s and cleans healthy revoked generations', scanPastDamagedCandidate);

async function scanUnprovenIdentity() {
  const test = await candidateFixture();
  await forgetJournal(test);
  expect(await scan(test)).toMatchObject({ examined: 1, deleted: 0 });
  expect(test.store.deletes).toBe(0);
  expect((await history(events.store, test.subject, 'test')).length).toBe(0);
}
it('never adopts a listed UID without independent journal or event evidence', scanUnprovenIdentity);

async function scanNonPersonal() {
  const test = await candidateFixture();
  test.store.finishDeletion();
  const other = { ...test.input, purpose: 'validation' as const, operationId: 'validation',
    generation: 2 };
  await test.store.custody.stage(other, material);
  await test.invalidate();
  expect(await scan(test)).toMatchObject({ examined: 1, deleted: 0 });
  expect(test.store.deletes).toBe(0);
}
it('keeps non-personal candidates even with a later profile revocation', scanNonPersonal);


async function refusesInvalidRecovery(result: 'status' | 'identity') {
  const test = await candidateFixture();
  await test.invalidate();
  const custody = test.store.restart();
  const actual = await custody.recover(test.input);
  const recovery = vi.spyOn(custody, 'recover');
  if (result === 'status') {
    recovery.mockResolvedValue({ status: 'conflict', identity: actual.identity! });
  } else {
    recovery.mockResolvedValue({ status: 'recovered' });
  }
  const removal = vi.spyOn(custody, 'remove');
  expect(await reconcileConnectionPage(events.store, test.db, custody, 'test'))
      .toMatchObject({ deleted: 0 });
  expect(removal).not.toHaveBeenCalled();
}
it.each(['status', 'identity'] as const)(
  'keeps candidates when recovery has an invalid %s', refusesInvalidRecovery);

async function refusesMissingLockBeforeReadingProfile() {
  const profile = { ...stage };
  function unavailable(): never {
    throw new Error('Profile read before lock check');
  }
  Object.defineProperty(profile, 'siloId', { get: unavailable });
  const work = vi.fn();
  await expect(withConnectionStage({}, profile, work)).rejects.toThrow(
    'Connection coordination unavailable');
  expect(work).not.toHaveBeenCalled();
}
it('refuses missing coordination before using candidate details', refusesMissingLockBeforeReadingProfile);

async function refusesUntrustedListing(change: string) {
  const test = await candidateFixture();
  await test.activate();
  await test.invalidate();
  if (change === 'missing') {
    delete test.store.secret.metadata.annotations['opencrane.ai/stage'];
  } else if (change === 'binding') {
    const altered = { ...test.input, appendUntil: 1 };
    test.store.secret.metadata.annotations['opencrane.ai/stage'] = JSON.stringify(altered);
  } else {
    test.store.secret.metadata.annotations['opencrane.ai/stage'] = '{';
  }
  await scan(test);
  expect(test.store.deletes).toBe(0);
}
it.each(['missing', 'binding', 'malformed'])(
  'keeps material with %s private discovery metadata', refusesUntrustedListing);

async function refusesUnboundedPage(kind: string) {
  const test = await candidateFixture();
  const original = structuredClone(test.store.secret);
  let body: string;
  if (kind === 'count') {
    body = JSON.stringify({ items: Array(26).fill(original), metadata: {} });
  } else if (kind === 'bytes') {
    original.metadata.annotations['fixture.test/padding'] = 'x'.repeat(1_048_576);
    body = JSON.stringify({ items: [original], metadata: {} });
  } else {
    body = JSON.stringify({ items: [original], metadata: { continue: 'x'.repeat(4097) } });
  }
  const fetch = vi.spyOn(globalThis, 'fetch');
  fetch.mockResolvedValue(new Response(body));
  try {
    expect(await scan(test)).toEqual({ status: 'unknown' });
    expect(test.store.deletes).toBe(0);
  } finally {
    fetch.mockRestore();
  }
}
it.each(['count', 'bytes', 'continuation'])(
  'refuses a custody page exceeding the %s bound', refusesUnboundedPage);


async function refusesMismatchedSavedStage() {
  const test = await candidateFixture();
  await test.activate();
  const rows = await history(events.store, test.subject, 'test');
  const saved = foldConnection(rows).data!;
  const changed = { ...saved, activation: { ...saved.activation, appendUntil: 1 } };
  const event = { ...rows[0]!.event, data: changed };
  const conflicting: StoredEvent[] = [{ ...rows[0]!, event }];
  await test.invalidate();
  const current = await history(events.store, test.subject, 'test');
  conflicting.push(current[1]!);
  await forgetJournal(test);
  async function* wrongRecord() {
    const recovered = await Promise.resolve(conflicting);
    yield* recovered;
  }
  const reading = vi.spyOn(events.store, 'readStream');
  reading.mockImplementation(wrongRecord);
  try {
    expect(await scan(test)).toMatchObject({ examined: 1, deleted: 0 });
    expect(test.store.deletes).toBe(0);
  } finally {
    reading.mockRestore();
  }
}
it('requires the saved activation to match the private stage before rebuilding records',
  refusesMismatchedSavedStage);

async function cleanupFixture() {
  const test = await candidateFixture(Date.now() + 60_000);
  await test.activate();
  const rows = await history(events.store, test.subject, 'test');
  const previous = foldConnection(rows).data!;
  async function revoke() {
    const data = { userId: test.input.userId, serverId: test.input.serverId,
      profile: test.input.profileId, revokedBy: test.input.userId,
      expectedSequence: rows[0]!.sequence, reason: 'owner_requested' };
    const event = envelope('test', test.subject, 'connection.revoked', data);
    event.principal = { kind: 'human', id: test.input.userId };
    await events.seed([event]);
    return event;
  }
  async function rotate() {
    const replacement = { ...test.input, generation: 2, operationId: 'rotation',
      expectedSequence: rows[0]!.sequence };
    const saved = await test.store.custody.stage(replacement, material);
    const activation = { ...previous.activation, generation: 2, operationId: 'rotation',
      expectedSequence: rows[0]!.sequence, reason: 'bearer_rotation' };
    const data = { ...previous, secretRef: `secret:${saved.identity!.reference}`, activation };
    const event = envelope('test', test.subject, 'connection.refreshed', data, 'rotation');
    event.principal = { kind: 'human', id: test.input.userId };
    await events.seed([event]);
    return { event, replacement };
  }
  function handler() {
    return connectionCleanupHandler(events.store, test.db, test.store.restart(), 'test');
  }
  return { ...test, revoke, rotate, handler };
}

async function reactsToRevocation() {
  const test = await cleanupFixture();
  const unrelated = { ...test.input, profileId: 'unrelated', operationId: 'unrelated' };
  await test.store.custody.stage(unrelated, material);
  const event = await test.revoke();
  expect(test.store.deletes).toBe(0);
  const connection = await events.client('command');
  const restarted = await createEventStore(connection);
  await forgetJournal(test);
  const first = connectionCleanupHandler(restarted, test.db, test.store.restart(), 'test');
  const second = test.handler();
  expect(first.eventTypes).toEqual(['connection.revoked', 'connection.refreshed']);
  const outcomes = await Promise.allSettled([first.handle(event, test.db), second.handle(event, test.db)]);
  for (const outcome of outcomes) {
    if (outcome.status === 'rejected') {
      expect(outcome.reason).toEqual(new Error('Connection cleanup unavailable'));
    }
  }
  // Retry lock contention as the queue does, using a fresh history read each time.
  await first.handle(event, test.db);
  await second.handle(event, test.db);
  expect(test.store.deletes).toBe(1);
  expect(test.store.secrets.size).toBe(1);
  expect(test.store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
}
it('cleans only saved revoked generations after restart and duplicate workers', reactsToRevocation);

async function reactsToRotation() {
  const test = await cleanupFixture();
  const rotated = await test.rotate();
  await test.handler().handle(rotated.event, test.db);
  expect(test.store.deletes).toBe(1);
  expect(await test.store.restart().recover(rotated.replacement)).toMatchObject({ status: 'recovered' });
  const rows = await history(events.store, test.subject, 'test');
  expect(foldConnection(rows).data?.activation.generation).toBe(2);
}
it('cleans the superseded generation after a saved bearer rotation', reactsToRotation);

async function retainsFailedReaction(failure: string) {
  const test = await cleanupFixture();
  const event = await test.revoke();
  const faults = [];
  function fail(): never {
    throw new Error(material);
  }
  if (failure === 'uid' || failure === 'resourceVersion') {
    test.store.secret.metadata[failure] = 'changed';
  } else if (failure === 'custody') {
    test.store.failReads();
  } else {
    const fault = failure === 'store'
      ? vi.spyOn(events.store, 'readStream') : vi.spyOn(test.db, 'lock');
    fault.mockImplementation(fail);
    faults.push(fault);
  }
  try {
    await expect(test.handler().handle(event, test.db)).rejects.toThrow(
      'Connection cleanup unavailable');
    expect(test.store.deletes).toBe(0);
    expect(test.store.secrets.size).toBe(1);
  } finally {
    for (const fault of faults) fault.mockRestore();
  }
  const rows = await history(events.store, test.subject, 'test');
  expect(foldConnection(rows).status).toBe('unavailable');
}
it.each(['uid', 'resourceVersion', 'custody', 'store', 'lock'])(
  'retains invalidated material and retries after a reaction %s failure', retainsFailedReaction);

async function ignoresUnsavedTrigger(change: string) {
  const test = await cleanupFixture();
  const event = await test.revoke();
  const altered = structuredClone(event);
  if (change === 'silo') altered.silo = 'other';
  if (change === 'subject') altered.subject = 'connection-other';
  if (change === 'id') altered.id = 'unsaved';
  if (change === 'data') {
    const data = connectionRevokedDataSchema.parse(event.data);
    altered.data = { ...data, revokedBy: 'other' };
  }
  if (change === 'id' || change === 'data') {
    await expect(test.handler().handle(altered, test.db))
      .rejects.toThrow('Connection cleanup unavailable');
  } else {
    await test.handler().handle(altered, test.db);
  }
  expect(test.store.deletes).toBe(0);
}
it.each(['silo', 'subject', 'id', 'data'])(
  'requires the exact saved trigger, including %s', ignoresUnsavedTrigger);

async function holdsLockUntilDeletionFinishes() {
  const database = pgDb(storage.queue);
  const test = await cleanupFixture();
  const event = await test.revoke();
  const custody = test.store.restart();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const remove = custody.remove.bind(custody);
  async function paused(...args: Parameters<typeof remove>) {
    entered.resolve();
    await release.promise;
    return remove(...args);
  }
  const removal = vi.spyOn(custody, 'remove');
  removal.mockImplementation(paused);
  const handler = connectionCleanupHandler(events.store, test.db, custody, 'test');
  const cleaning = handler.handle(event, test.db);
  const inject = vi.fn();
  try {
    await entered.promise;
    await expect(withConnectionStage(database, test.input, inject))
      .rejects.toThrow('Connection coordination unavailable');
    expect(inject).not.toHaveBeenCalled();
    expect(test.store.deletes).toBe(0);
  } finally {
    release.resolve();
    await cleaning;
  }
  expect(test.store.deletes).toBe(1);
}
it('holds the shared profile lock until the exact delete finishes', holdsLockUntilDeletionFinishes);

async function refusesDifferentSavedBinding(field: keyof ConnectionStage) {
  const test = await candidateFixture();
  await test.activate();
  await test.invalidate();
  const custody = test.store.restart();
  const recover = vi.spyOn(custody, 'recover');
  const candidate = { ...test.input };
  const value = candidate[field];
  const mismatch = { [field]: typeof value === 'number' ? value + 1 : 'different' };
  Object.assign(candidate, mismatch);
  // Return valid saved events even for the wrong requested stream to test the recovery boundary.
  const rows = await history(events.store, test.subject, 'test');
  async function* wrongStream() {
    yield* await Promise.resolve(rows);
  }
  const read = vi.spyOn(events.store, 'readStream');
  read.mockImplementation(wrongStream);
  try {
    expect(await reconcileConnectionStage(events.store, test.db, custody, candidate))
      .toEqual({ status: 'retained' });
    if (field === 'siloId') {
      expect(recover).not.toHaveBeenCalled();
    } else {
      expect(recover).toHaveBeenCalledOnce();
      expect(recover.mock.calls[0]?.[1] === undefined).toBe(true);
    }
    expect(test.store.deletes).toBe(0);
  } finally {
    read.mockRestore();
  }
}
const savedBindings: (keyof ConnectionStage)[] = ['siloId', 'userId', 'serverId', 'profileId',
  'connectionId', 'purpose', 'generation', 'endpointDigest', 'operationId',
  'expectedSequence', 'appendUntil'];
it.each(savedBindings)('refuses recovery evidence with a different %s', refusesDifferentSavedBinding);

async function refusesUnlistedPage(throws: boolean) {
  const test = await candidateFixture();
  await test.invalidate();
  const custody = test.store.restart();
  function unavailable() {
    if (throws) throw new Error(material);
    const result = { status: 'unknown' as const };
    const unexpected = { stages: [test.input], continuation: 'private' };
    Object.assign(result, unexpected);
    return Promise.resolve(result);
  }
  const listing = vi.spyOn(custody, 'candidates');
  listing.mockImplementation(unavailable);
  expect(await reconcileConnectionPage(events.store, test.db, custody, 'test'))
    .toEqual({ status: 'unknown' });
  expect(test.store.deletes).toBe(0);
}
it.each([false, true])('retains a failed candidate page (throws: %s)', refusesUnlistedPage);

async function retriesWithTheHandlerRuntime() {
  const test = await cleanupFixture();
  const event = await test.revoke();
  const custody = test.store.restart();
  const recovery = vi.spyOn(custody, 'recover');
  const unknown = { status: 'unknown' as const };
  recovery.mockResolvedValueOnce(unknown);
  const handler = connectionCleanupHandler(events.store, test.db, custody, 'test');
  const completed = Promise.withResolvers<void>();
  const transaction = test.db.transaction.bind(test.db);
  let failures = 0;
  async function observe<Result>(work: (tx: Query) => Promise<Result>): Promise<Result> {
    try {
      const result = await transaction(work);
      const receipts = await test.db.query(
        "SELECT 1 FROM handler_receipts WHERE handler='cleanup-connection' AND event_id=$1",
        [event.id]);
      if (receipts.rows.length) completed.resolve();
      return result;
    } catch (error) {
      failures += 1;
      throw error;
    }
  }
  test.db.transaction = observe;
  const logger = createLogger('connection-cleanup-test');
  const logged = vi.spyOn(logger, 'info');
  const options = { db: test.db, logger, silo: 'test',
    handlers: [handler], retryLimit: 1, retryDelay: 0 };
  const runtime = new HandlerRuntime(options);
  async function enqueue(tx: Parameters<typeof handler.handle>[1]) {
    await runtime.enqueue(handler, event, tx);
  }
  try {
    await runtime.start();
    await test.db.transaction(enqueue);
    await runtime.work(2);
    await completed.promise;
    expect(failures).toBe(1);
    expect(test.store.deletes).toBe(1);
    expect(await runtime.deadLetters('cleanup-connection')).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  } finally {
    await runtime.stop();
  }
}
it('retries retained cleanup through the real queue without logging event identities',
  retriesWithTheHandlerRuntime);

async function rejectsRecoveryWithoutSavedActivation(closed: boolean) {
  const test = await candidateFixture();
  if (closed) await test.activate();
  const rows = await history(events.store, test.subject, 'test');
  const data = { userId: test.input.userId, serverId: test.input.serverId,
    profile: test.input.profileId, operationId: 'closed-operation',
    generation: closed ? 2 : 1, expectedSequence: rows.at(-1)?.sequence ?? 0,
    appendUntil: test.input.appendUntil, reason: 'append_deadline_passed' };
  const event = envelope('test', test.subject, 'connection.operation_closed', data);
  await events.seed([event]);
  const candidate = { ...test.input, operationId: event.id };
  const custody = test.store.restart();
  const recover = vi.spyOn(custody, 'recover');
  expect(await reconcileConnectionStage(events.store, test.db, custody, candidate))
    .toEqual({ status: 'retained' });
  expect(recover).toHaveBeenCalledOnce();
  expect(recover.mock.calls[0]?.[1] === undefined).toBe(true);
  expect(test.store.deletes).toBe(0);
}
it.each([false, true])('requires a matching saved activation (previous activation: %s)',
  rejectsRecoveryWithoutSavedActivation);

async function loadsPrivateCustodyConfiguration() {
  const test = await candidateFixture();
  const config = { apiUrl: test.store.apiUrl, namespace: 'custody',
    journalDirectory: test.store.directory, currentKeyId: keyring.currentKeyId,
    keys: { fixture: keyring.keys.fixture.toString('base64') } };
  const filename = `${test.store.directory}/configuration.json`;
  await writeFile(filename, JSON.stringify(config));
  const loaded = await connectionCustodyFromFile(filename);
  if (!loaded) {
    throw new Error('Connection custody configuration did not load');
  }
  expect(await loaded.recover(test.input)).toMatchObject({ status: 'recovered' });
  await writeFile(filename, material);
  await expect(connectionCustodyFromFile(filename)).rejects.toThrow(
    'Connection custody configuration unavailable');
}
it('loads mounted private custody settings and hides malformed file contents',
  loadsPrivateCustodyConfiguration);

async function refusesIneffectiveSavedRevocation() {
  const test = await cleanupFixture();
  const data = { userId: test.input.userId, serverId: test.input.serverId,
    profile: test.input.profileId, revokedBy: test.input.userId,
    expectedSequence: 0, reason: 'owner_requested' };
  const event = envelope('test', test.subject, 'connection.revoked', data);
  event.principal = { kind: 'human', id: test.input.userId };
  await events.seed([event]);
  await expect(test.handler().handle(event, test.db))
    .rejects.toThrow('Connection cleanup unavailable');
  expect(test.store.deletes).toBe(0);
  expect(await test.store.restart().recover(test.input)).toMatchObject({ status: 'recovered' });
}
it('retains material when a saved revoke did not target the current revision',
  refusesIneffectiveSavedRevocation);

function runningScan(test: ScanInput, intervalMs?: number) {
  const stop = new AbortController();
  const records: ScanRecord[] = [];
  let pageCompleted = Promise.withResolvers<void>();
  function info(counts: ScanRecord['counts'], message: string) {
    records.push({ counts, message });
    pageCompleted.resolve();
    pageCompleted = Promise.withResolvers<void>();
  }
  const options = { silo: 'test', signal: stop.signal, intervalMs, logger: { info } };
  const done = scanConnections(events.store, test.db, test.store.restart(), options);
  async function close() {
    stop.abort();
    expect(await done).toBeUndefined();
  }
  async function pages(count = 1) {
    // Wait for completed pages rather than a separate polling deadline under load.
    while (records.length < count) {
      await pageCompleted.promise;
    }
  }
  return { stop, done, records, close, pages };
}

async function startupRemovesAbandonedRotation() {
  const test = await cleanupFixture();
  const rows = await history(events.store, test.subject, 'test');
  const rotation = { ...test.input, generation: 2, operationId: 'abandoned-rotation',
    expectedSequence: rows[0]!.sequence };
  const saved = await test.store.custody.stage(rotation, material);
  const first = runningScan(test);
  try {
    await first.pages();
    expect(test.store.deletes).toBe(0);
  } finally {
    await first.close();
  }
  await test.revoke();
  const now = vi.spyOn(Date, 'now');
  now.mockReturnValue(rotation.appendUntil + 1);
  const restarted = runningScan(test);
  try {
    await restarted.pages();
    expect(test.store.secrets.has(saved.identity!.reference)).toBe(false);
    expect(test.store.deletes).toBe(2);
    expect(test.store.preconditions).toEqual({ uid: 'uid-original', resourceVersion: '1' });
    expect(restarted.records).toEqual([
      { counts: { examined: 2, deleted: 2 }, message: 'Connection custody page scanned' },
    ]);
  } finally {
    await restarted.close();
    now.mockRestore();
  }
}
it('startup scan removes an unsaved rotation after revoke and restart',
  startupRemovesAbandonedRotation);

async function intervalCleansExhaustedReaction() {
  const test = await cleanupFixture();
  const isolated = await databases();
  const database = pgDb(isolated.queue);
  test.db = waitingCleanupDatabase(database);
  const event = await test.revoke();
  test.store.failDeletes(true);
  const cleanup = connectionCleanupHandler(events.store, test.db, test.store.restart(), 'test');
  const attemptDeletes: number[] = [];
  async function handle(...parameters: Parameters<typeof cleanup.handle>) {
    const before = test.store.deleteAttempts;
    try {
      await cleanup.handle(...parameters);
    } finally {
      attemptDeletes.push(test.store.deleteAttempts - before);
    }
  }
  const handler = { ...cleanup, handle };
  const logger = createLogger('scan-exhaustion-test');
  const runtime = new HandlerRuntime({ db: test.db, logger, silo: 'test',
    handlers: [handler], retryDelay: 0 });
  async function enqueue(tx: Query) {
    await runtime.enqueue(handler, event, tx);
  }
  async function exhausted() {
    return (await runtime.deadLetters(handler.name)).length === 1;
  }
  let scan: ReturnType<typeof runningScan> | undefined;
  try {
    await runtime.start();
    await test.db.transaction(enqueue);
    await runtime.work(2);
    await until(exhausted, 80_000);
    expect(attemptDeletes).toEqual([1, 1, 1, 1, 1, 1]);
    expect(test.store.deleteAttempts).toBe(6);
    const failed = await runtime.deadLetters(handler.name);
    const expectedFailedJobs = [{ state: 'failed', retryCount: 5 }];
    expect(failed).toMatchObject(expectedFailedJobs);
    expect(JSON.stringify(failed)).not.toContain(material);
    scan = runningScan(test, 100);
    await scan.pages();
    expect(test.store.deletes).toBe(0);
    test.store.failDeletes(false);
    function deleted() {
      return test.store.deletes === 1;
    }
    await until(deleted);
    await scan.close();
    expect(scan.records.length).toBeGreaterThan(1);
    expect(test.store.deletes).toBe(1);
    expect(await runtime.deadLetters(handler.name)).toEqual(failed);
  } finally {
    await scan?.close();
    await runtime.stop();
    await isolated.close();
  }
}
it('interval scan removes copies after every reaction retry fails and keeps the failed job',
  intervalCleansExhaustedReaction, 90_000);

function waitingCleanupDatabase(database: Db): Db {
  function waitForCleanupLock<Result>(name: string, work: (db: Db) => Promise<Result>) {
    // Wait for the real lock so acquisition delays cannot skip the cleanup being checked.
    // Keep the production deadline covered by the separate lock contention tests.
    return database.lock!(name, work);
  }
  return { ...database, lock: waitForCleanupLock };
}

async function pagedScan(restart: boolean) {
  const test = await candidateFixture();
  for (let index = 1; index < 53; index += 1) {
    const candidate = { ...test.input, generation: index + 1, operationId: `scan-${index}` };
    const saved = await test.store.custody.stage(candidate, material);
    expect(saved.status).toBe('staged');
  }
  await test.invalidate();
  const savedRows = await history(events.store, test.subject, 'test');
  expect(savedRows).toHaveLength(1);
  expect(savedRows[0]!.event.type).toBe('connection.revoked');
  async function* savedHistory(subject: string, fromSequence = 1) {
    expect(subject).toBe(test.subject);
    const rows = await Promise.resolve(savedRows);
    for (const row of rows) {
      if (row.sequence >= fromSequence) {
        yield structuredClone(row);
      }
    }
  }
  const names = [...test.store.secrets.keys()];
  expect(names).toHaveLength(53);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function pauseSecondPage() {
    if (test.store.listings.length === 2 && restart) {
      entered.resolve();
      await release.promise;
    }
  }
  test.store.onList(pauseSecondPage);
  // Keep history fixed so this test checks paging rather than live read deadlines.
  const reading = vi.spyOn(events.store, 'readStream');
  reading.mockImplementation(savedHistory);
  const scan = runningScan(test);
  try {
    if (restart) {
      await entered.promise;
      scan.stop.abort();
      release.resolve();
      await scan.close();
      expect(test.store.listings).toHaveLength(2);
      const resumed = runningScan(test);
      try {
        await resumed.pages();
      } finally {
        await resumed.close();
      }
    } else {
      await scan.pages(3);
      expect(scan.records).toEqual([
        { counts: { examined: 25, deleted: 25 }, message: 'Connection custody page scanned' },
        { counts: { examined: 25, deleted: 25 }, message: 'Connection custody page scanned' },
        { counts: { examined: 3, deleted: 3 }, message: 'Connection custody page scanned' },
      ]);
      expect(test.store.pages).toEqual([25, 25, 3]);
    }
  } finally {
    release.resolve();
    try {
      await scan.close();
    } finally {
      reading.mockRestore();
    }
  }
  const listedNames = [...test.store.listedNames];
  listedNames.sort();
  names.sort();
  expect(listedNames).toEqual(names);
  expect(test.store.removals).toHaveLength(53);
  for (const name of names) {
    function matches(removal: { name: string }) {
      return removal.name === name;
    }
    const matching = test.store.removals.filter(matches);
    expect(matching).toEqual([{ name, preconditions: { uid: 'uid-original', resourceVersion: '1' } }]);
  }
  const rows = await history(events.store, test.subject, 'test');
  expect(rows).toHaveLength(1);
  expect(rows[0]!.event.type).toBe('connection.revoked');
}
it.each([false, true])('scan examines all 53 candidates, with mid-page restart: %s', pagedScan);

async function withSlowConnections(work: () => Promise<void>, count = 2) {
  const realNow = performance.now.bind(performance);
  let elapsed = 0;
  let slowConnections = 0;
  function now() {
    return realNow() + elapsed;
  }
  function acquired() {
    if (slowConnections < count) {
      // Model connections arriving after the production acquisition deadline.
      // Advance the clock instead of sleeping or depending on machine load.
      elapsed += 101;
      slowConnections += 1;
    }
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  storage.queue.on('acquire', acquired);
  try {
    await work();
    expect(slowConnections).toBe(count);
  } finally {
    storage.queue.off('acquire', acquired);
    clock.mockRestore();
  }
}
async function pagedScanWithSlowConnections() {
  async function scan() {
    await pagedScan(false);
  }
  await withSlowConnections(scan);
}
it('scan examines all 53 candidates once after two slow database connections',
  pagedScanWithSlowConnections);

async function closesWithSlowConnection() {
  await withSlowConnections(closesUnknownAppend, 1);
}
it('closes an expired idle stage after a slow database connection', closesWithSlowConnection);

async function pagedScanWithUnavailableReads() {
  const readStream = events.store.readStream.bind(events.store);
  let reads = 0;
  async function* interrupted(...parameters: Parameters<typeof readStream>) {
    reads += 1;
    if (reads === 2 || reads === 3) {
      throw new Error('Synthetic event history unavailable');
    }
    yield* readStream(...parameters);
  }
  const reading = vi.spyOn(events.store, 'readStream');
  reading.mockImplementation(interrupted);
  try {
    await pagedScan(false);
    expect(reads).toBe(1);
  } finally {
    reading.mockRestore();
  }
}
it('loads saved history before checking paging through every candidate',
  pagedScanWithUnavailableReads);

async function slowAndUnknownPages() {
  const test = await candidateFixture();
  for (let index = 1; index < 26; index += 1) {
    const candidate = { ...test.input, generation: index + 1, operationId: `retry-${index}` };
    await test.store.custody.stage(candidate, material);
  }
  await test.invalidate();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function controlPages() {
    const count = test.store.listings.length;
    if (count === 1) {
      entered.resolve();
      await release.promise;
    }
    if (count === 2) {
      test.store.failLists(2);
    }
  }
  test.store.onList(controlPages);
  const scan = runningScan(test, 50);
  try {
    await entered.promise;
    await delay(160);
    expect(test.store.listings).toEqual(['']);
    expect(test.store.maximumLists).toBe(1);
    release.resolve();
    function deleted() {
      return test.store.deletes === 26;
    }
    await until(deleted);
    await scan.close();
    const requests = test.store.listings;
    expect(requests[1]).toBeTruthy();
    expect(requests.slice(0, 4)).toEqual(['', requests[1], requests[1], '']);
    const stoppedCount = requests.length;
    await delay(160);
    expect(requests).toHaveLength(stoppedCount);
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(1);
    const output = JSON.stringify({ records: scan.records, events: rows });
    expect(output).not.toContain(requests[1]);
    expect(output).not.toContain(material);
    expect(output).not.toContain('secret:');
    expect(output).not.toContain('credential.released');
  } finally {
    release.resolve();
    await scan.close();
  }
}
it('scan serialises slow pages, retries unknown pages unchanged and resets expired continuations',
  slowAndUnknownPages);

async function scanRetainsCurrentUnknownAndLate() {
  const test = await candidateFixture(Date.now() + 60_000);
  const uncertain = { ...test.input, profileId: 'uncertain', operationId: 'uncertain' };
  const unknown = await test.store.custody.stage(uncertain, material);
  await test.activate();
  const rows = await history(events.store, test.subject, 'test');
  const data = foldConnection(rows).data!;
  const revoked = envelope('test', 'connection-member-a-server-a-uncertain', 'connection.revoked',
    { userId: uncertain.userId, serverId: uncertain.serverId, profile: uncertain.profileId,
      revokedBy: uncertain.userId });
  await events.seed([revoked]);
  const late = { ...test.input, profileId: 'late', operationId: 'late' };
  const staged = await test.store.custody.stage(late, material);
  async function saveDuringList() {
    const event = { ...rows[0]!.event, id: late.operationId,
      subject: 'connection-member-a-server-a-late', data: { ...data, profile: 'late',
        secretRef: `secret:${staged.identity!.reference}`,
        activation: { ...data.activation, operationId: late.operationId } } };
    await events.seed([event]);
  }
  test.store.onList(saveDuringList);
  const scan = runningScan(test);
  try {
    await scan.pages();
    expect(scan.records[0]?.counts).toEqual({ examined: 3, deleted: 0 });
    expect(test.store.deletes).toBe(0);
    for (const identity of [unknown.identity!, staged.identity!]) {
      expect(test.store.secrets.has(identity.reference)).toBe(true);
    }
  } finally {
    await scan.close();
  }
}
it('scan keeps current and uncertain generations and an activation saved during its pass',
  scanRetainsCurrentUnknownAndLate);

async function keepsForeignCurrentCopy() {
  const test = await candidateFixture();
  await test.invalidate();
  const foreign = await natsFixture();
  const input = { ...test.input, siloId: 'foreign', profileId: 'foreign-profile',
    operationId: 'foreign-operation', appendUntil: Date.now() - 60_000 };
  const staged = await test.store.custody.stage(input, material);
  const subject = `connection-${input.userId}-${input.serverId}-${input.profileId}`;
  const activation = { connectionId: input.connectionId, ownerKind: 'personal',
    purpose: 'personal', generation: 1, uid: staged.identity!.uid,
    resourceVersion: staged.identity!.resourceVersion, endpointDigest: input.endpointDigest,
    operationId: input.operationId, changedBy: input.userId, expectedSequence: 0,
    appendUntil: input.appendUntil, reason: 'bearer_create' };
  const data = { userId: input.userId, serverId: input.serverId, profile: input.profileId,
    secretRef: `secret:${staged.identity!.reference}`, activation };
  const event = envelope('foreign', subject, 'connection.created', data, input.operationId);
  event.principal = { kind: 'human', id: input.userId };
  event.time = new Date(input.appendUntil - 1000).toISOString();
  await foreign.seed([event]);
  const localPosition = await events.store.head();
  const lock = vi.spyOn(test.db, 'lock');
  const scan = runningScan(test);
  try {
    await scan.pages();
    const current = foldConnection(await history(foreign.store, subject, 'foreign'));
    expect(current.status).toBe('saved_unverified');
    expect(current.data?.secretRef === `secret:${staged.identity!.reference}`).toBe(true);
    const localRows = await history(events.store, subject, 'foreign');
    expect(test.store.secrets.has(staged.identity!.reference)).toBe(true);
    expect(localRows).toEqual([]);
    expect(await events.store.head()).toBe(localPosition);
    expect(scan.records).toEqual([
      { counts: { examined: 2, deleted: 1 }, message: 'Connection custody page scanned' },
    ]);
    expect(test.store.deletes).toBe(1);
    expect(lock).toHaveBeenCalledTimes(1);
  } finally {
    await scan.close();
    lock.mockRestore();
    await foreign.close();
  }
}
it('scan keeps and counts a foreign current copy on a mixed custody page', keepsForeignCurrentCopy);

async function scansEveryFifteenMinutesByDefault() {
  const test = await candidateFixture();
  await test.invalidate();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const scan = runningScan(test);
  try {
    await scan.pages();
    expect(test.store.listings).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(899_999);
    await delay(50);
    expect(test.store.listings).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await scan.pages(2);
    expect(test.store.listings).toHaveLength(2);
  } finally {
    await scan.close();
    vi.useRealTimers();
  }
}
it('scan defaults to exactly fifteen minutes between passes', scansEveryFifteenMinutesByDefault);

async function clearsUnknownAfterSuccess() {
  const test = await candidateFixture();
  for (let index = 1; index < 26; index += 1) {
    const candidate = { ...test.input, generation: index + 1, operationId: `reset-${index}` };
    await test.store.custody.stage(candidate, material);
  }
  await test.invalidate();
  function failSeparatePages() {
    const count = test.store.listings.length;
    if (count === 1 || count === 3) {
      test.store.failLists(1);
    }
    return Promise.resolve();
  }
  test.store.onList(failSeparatePages);
  const scan = runningScan(test, 50);
  try {
    function deleted() {
      return test.store.deletes === 26;
    }
    await until(deleted);
    await scan.close();
    const requests = test.store.listings;
    expect(requests[2]).toBeTruthy();
    expect(requests.slice(0, 4)).toEqual(['', '', requests[2], requests[2]]);
    expect(test.store.maximumLists).toBe(1);
  } finally {
    await scan.close();
  }
}
it('scan clears consecutive unknown state after a successful page', clearsUnknownAfterSuccess);

async function exchangesOnce() {
  const test = await exchangeFixture();
  try {
    const results = await Promise.all([test.run(), test.run()]);
    expect(results).toContainEqual(expect.objectContaining({ status: 'unconfirmed' }));
    expect(test.sends).toBe(1);
    const recovered = await test.run(true);
    expect(recovered.status).toBe('unconfirmed');
    expect(test.sends).toBe(1);
    expect(test.store.creates).toBe(3);
    expect(Buffer.from(test.store.secret.data.token, 'base64').toString()).toBe(test.responseText);
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(2);
    expect(foldConnection(rows).status).toBe('unavailable');
    expect(test.sends).toBe(1);
    const publicData = JSON.stringify({ results, recovered, rows });
    const canaries = ['result-canary', 'private-callback-canary'];
    for (const secret of test.store.secrets.values()) {
      const contents = Buffer.from(secret.data.token, 'base64').toString();
      const parsed = z.object({ state: z.string(), verifier: z.string() }).safeParse(JSON.parse(contents));
      if (parsed.success) {
        canaries.push(parsed.data.state, parsed.data.verifier);
      }
    }
    for (const canary of canaries) {
      expect(publicData).not.toContain(canary);
    }
  } finally {
    await test.providerFixture.close();
  }
}
it('sends one OAuth exchange concurrently and recovers its exact unconfirmed reply', exchangesOnce);

async function keepsUnknownExchange(mode: string) {
  const test = await exchangeFixture(mode);
  const claimSend = test.custody.claimSend.bind(test.custody);
  async function existingMarker(...args: Parameters<typeof claimSend>) {
    expect(await claimSend(...args)).toBe(true);
    if (mode === 'marker') {
      throw new Error('result-canary');
    }
    return claimSend(...args);
  }
  const hasMarker = mode === 'marker' || mode === 'existing';
  if (hasMarker) {
    vi.spyOn(test.custody, 'claimSend').mockImplementationOnce(existingMarker);
  }
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(await test.run(true)).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(hasMarker ? 0 : 1);
    expect(test.store.creates).toBe(2);
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it.each(['crash', 'timeout', 'marker', 'existing'])('never resends OAuth after a possible send: %s', keepsUnknownExchange);

async function refusesExchangeChange(point: string, change: string) {
  const test = await exchangeFixture();
  async function changeNow() {
    if (change === 'expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil);
    } else {
      await changeConsentAccess(test, change);
    }
  }
  if (point === 'read') {
    const read = test.custody.readAttempt.bind(test.custody);
    async function changedRead(...args: Parameters<typeof read>) {
      const result = await read(...args);
      await changeNow();
      return result;
    }
    vi.spyOn(test.custody, 'readAttempt').mockImplementationOnce(changedRead);
  } else {
    test.before(changeNow);
  }
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(point === 'read' ? 0 : 1);
    expect(test.store.creates).toBe(2);
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it.each([
  ['read', 'removed'], ['read', 'disabled'], ['read', 'configuration'], ['read', 'expiry'],
  ['provider', 'removed'], ['provider', 'disabled'], ['provider', 'configuration'],
  ['provider', 'expiry'],
])('refuses OAuth after %s wait changes access: %s', refusesExchangeChange);

async function damagedExchangeResult(change: string) {
  const test = await exchangeFixture();
  try {
    expect((await test.run()).status).toBe('unconfirmed');
    if (change === 'uid') {
      test.store.secret.metadata.uid = 'recreated';
    } else if (change === 'version') {
      test.store.secret.metadata.resourceVersion = '2';
    } else if (change === 'material') {
      test.store.secret.data.token = Buffer.from('{}').toString('base64');
    } else {
      test.store.secrets.delete(test.store.secret.metadata.name);
    }
    expect(await test.run(true)).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(1);
  } finally {
    await test.providerFixture.close();
  }
}
it.each(['uid', 'version', 'material', 'missing'])(
  'refuses changed saved OAuth result: %s', damagedExchangeResult);

async function lostExchangeReply() {
  const test = await exchangeFixture();
  const stageResult = test.custody.stage.bind(test.custody);
  async function loseReply(...args: Parameters<typeof stageResult>): Promise<never> {
    await stageResult(...args);
    throw new Error('result-canary', { cause: new Error('private-callback-canary') });
  }
  vi.spyOn(test.custody, 'stage').mockImplementationOnce(loseReply);
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect((await test.run(true)).status).toBe('unconfirmed');
    expect(test.sends).toBe(1);
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it('recovers an exact saved OAuth response after its staging reply is lost', lostExchangeReply);

async function refusesJournalFlush(point: string) {
  const test = await exchangeFixture();
  const descriptor = await open(test.store.directory, 'r');
  function failSync() {
    return Promise.reject(new Error('result-canary'));
  }
  function hasSync(value: object | null): value is Pick<typeof descriptor, 'sync'> {
    return value !== null && 'sync' in value && typeof value.sync === 'function';
  }
  function failFlush() {
    const prototype = Reflect.getPrototypeOf(descriptor);
    if (!hasSync(prototype)) {
      throw new Error('Fixture file handle unavailable');
    }
    vi.spyOn(prototype, 'sync').mockImplementation(failSync);
    return Promise.resolve();
  }
  const claimSend = test.custody.claimSend.bind(test.custody);
  async function failSendFlush(...args: Parameters<typeof claimSend>) {
    await failFlush();
    return claimSend(...args);
  }
  if (point === 'send') {
    vi.spyOn(test.custody, 'claimSend').mockImplementationOnce(failSendFlush);
  } else {
    test.before(failFlush);
  }
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(await test.run(true)).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(point === 'send' ? 0 : 1);
  } finally {
    vi.restoreAllMocks();
    await descriptor.close();
    await test.providerFixture.close();
  }
}
it.each(['send', 'result'])('refuses OAuth %s when the journal cannot flush', refusesJournalFlush);

async function refusesForeignClaimReadback() {
  const test = await callbackFixture();
  const read = events.store.readStream.bind(events.store);
  async function* foreignClaim(subject: string, from?: number, deadline?: number) {
    for await (const row of read(subject, from, deadline)) {
      if (subject === test.subject && row.event.type === 'connection.oauth_exchange_claimed') {
        const data = savedEventFields.parse(row.event.data);
        const event = { ...row.event, data: { ...data, workerId: 'different-worker' } };
        yield { ...row, event };
      } else {
        yield row;
      }
    }
  }
  vi.spyOn(events.store, 'readStream').mockImplementation(foreignClaim);
  try {
    expect(await test.callback()).toEqual({ status: 'unknown' });
  } finally {
    vi.restoreAllMocks();
  }
}
it('refuses another OAuth worker claim during callback readback', refusesForeignClaimReadback);

async function refusesChangedExchangeMaterial(kind: string, change: string) {
  const test = await exchangeFixture();
  try {
    for (const secret of test.store.secrets.values()) {
      const contents = Buffer.from(secret.data.token, 'base64').toString();
      if (!contents.includes(`"${kind}"`)) {
        continue;
      }
      if (change === 'uid') {
        secret.metadata.uid = 'recreated';
      } else if (change === 'version') {
        secret.metadata.resourceVersion = '2';
      } else {
        secret.data.token = Buffer.from('{}').toString('base64');
      }
    }
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(0);
  } finally {
    await test.providerFixture.close();
  }
}
it.each([
  ['code', 'uid'], ['code', 'version'], ['code', 'material'],
  ['verifier', 'uid'], ['verifier', 'version'], ['verifier', 'material'],
])('refuses changed OAuth %s custody: %s', refusesChangedExchangeMaterial);

async function refusesCopiedClaim() {
  const test = await exchangeFixture();
  try {
    const copied = structuredClone(test.claim);
    expect(await test.run(false, copied)).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(0);
    expect((await test.run()).status).toBe('unconfirmed');
    expect(test.sends).toBe(1);
  } finally {
    await test.providerFixture.close();
  }
}
it('cannot turn an OAuth claim readback into live send permission', refusesCopiedClaim);


async function refusesAfterProviderLookup() {
  const test = await exchangeFixture();
  const resolve = test.providerFixture.network.resolve!;
  async function changedLookup(...args: Parameters<typeof resolve>) {
    const addresses = await resolve(...args);
    await changeConsentAccess(test, 'disabled');
    return addresses;
  }
  test.providerFixture.network.resolve = changedLookup;
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(0);
  } finally {
    await test.providerFixture.close();
  }
}
it('rechecks OAuth permission after provider address lookup and before sending',
  refusesAfterProviderLookup);


async function verifiesSavedIdentity() {
  const test = await exchangeFixture('valid', true);
  try {
    const consentUrl = new URL(test.started.consentUrl);
    const nonce = consentUrl.searchParams.get('nonce');
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    const result = await test.run();
    expect(result).toMatchObject({ status: 'unconfirmed',
      verifiedIdentity: { issuer: test.configuration.issuer, subject: 'account-123' } });
    const stored = test.store.secret;
    const rawReply = Buffer.from(stored.data.token, 'base64');
    expect(rawReply.toString()).toBe(test.responseText);
    expect(await test.run(true)).toEqual(result);
    expect(test.sends).toBe(1);
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(2);
    expect(foldConnection(rows).status).toBe('unavailable');
    const exposed = JSON.stringify({ result, rows });
    for (const canary of ['result-canary', 'provider-name-canary', nonce!, test.responseText]) {
      expect(exposed).not.toContain(canary);
    }
  } finally {
    await test.providerFixture.close();
  }
}
it('verifies the exact saved OAuth reply on reload without another send or activation',
  verifiesSavedIdentity);

async function refusesMissingSavedIdentity() {
  const test = await exchangeFixture('missing', true);
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(await test.run(true)).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(1);
    const rawReply = Buffer.from(test.store.secret.data.token, 'base64');
    expect(rawReply.toString()).toBe(test.responseText);
  } finally {
    await test.providerFixture.close();
  }
}
it('keeps a saved OAuth reply with missing identity private and never resends',
  refusesMissingSavedIdentity);

async function refusesFinalIdentityChange(change: string) {
  const test = await exchangeFixture('valid', true);
  const read = test.custody.readAttempt.bind(test.custody);
  let changed = false;
  async function changedRead(...args: Parameters<typeof read>) {
    if (test.store.creates !== 3 || args[0].expectedSequence === 0 || changed) {
      return read(...args);
    }
    changed = true;
    const saved = test.store.secrets.get(args[1].reference)!;
    if (change === 'uid') {
      saved.metadata.uid = 'replacement';
    } else if (change === 'version') {
      saved.metadata.resourceVersion = '2';
    } else if (change === 'dependency') {
      throw new Error('dependency-private-canary', { cause: new Error('result-canary') });
    }
    const result = await read(...args);
    if (change === 'expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil);
    } else if (change === 'key') {
      test.configuration.identityVerification!.publicKey += 'changed';
    } else if (!['uid', 'version', 'identity-expiry'].includes(change)) {
      await changeConsentAccess(test, change);
    }
    return result;
  }
  vi.spyOn(test.custody, 'readAttempt').mockImplementation(changedRead);
  const load = test.loader.loadConfiguration;
  const identityExpiredAt = Date.now() + 90_000;
  async function expireDuringAccessCheck() {
    if (changed && change === 'identity-expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(identityExpiredAt);
    }
    return load();
  }
  vi.spyOn(test.loader, 'loadConfiguration').mockImplementation(expireDuringAccessCheck);
  try {
    expect(await test.run()).toEqual({ status: 'unknown' });
    expect(changed).toBe(true);
    expect(test.sends).toBe(1);
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it.each(['removed', 'rejoined', 'disabled', 'configuration', 'key', 'expiry', 'uid',
  'version', 'dependency', 'identity-expiry'])(
  'refuses OAuth identity when final recovery changes %s', refusesFinalIdentityChange);

async function refusesChangedIdentitySession() {
  const test = await exchangeFixture('valid', true);
  try {
    const result = await test.run();
    expect(result.status).toBe('unconfirmed');
    test.session.sessionDigest = 'c'.repeat(64);
    expect(await test.run(true)).toEqual({ status: 'unknown' });
    expect(test.sends).toBe(1);
  } finally {
    await test.providerFixture.close();
  }
}
it('refuses saved OAuth identity from a changed session', refusesChangedIdentitySession);

async function confirmsOneGeneration() {
  const test = await exchangeFixture('valid', true);
  try {
    const evidence = await test.run();
    expect(await confirmAccount(test, evidence, false)).toEqual({ status: 'unknown' });
    expect(await confirmAccount(test, structuredClone(evidence))).toEqual({ status: 'unknown' });
    expect(test.store.creates).toBe(3);
    const results = await Promise.all([
      confirmAccount(test, evidence), confirmAccount(test, evidence),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({ status: 'saved', generation: 1, callsAvailable: false });
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(3);
    const folded = foldConnection(rows);
    expect(folded.status).toBe('unavailable');
    expect(folded.data?.activation).toMatchObject({ reason: 'oauth_confirmed', generation: 1,
      account: { issuer: test.configuration.issuer, subject: 'account-123',
        scopes: ['read'], expiresAt: Date.parse(rows[1]!.event.time) + 3600_000 } });
    expect(folded.data?.secretRef).toBe(`secret:${test.store.secret.metadata.name}`);
    expect(folded.data?.activation.uid).toBe(test.store.secret.metadata.uid);
    expect(folded.data?.activation.resourceVersion).toBe(test.store.secret.metadata.resourceVersion);
    expect(Buffer.from(test.store.secret.data.token, 'base64').toString()).toBe(test.responseText);
    const stage = vi.spyOn(test.custody, 'stage');
    const reads = vi.spyOn(test.custody, 'readAttempt');
    vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil + 1);
    expect(await confirmAccount(test, undefined)).toEqual(results[0]);
    expect(foldConnection(rows)).toEqual(folded);
    expect(stage).not.toHaveBeenCalled();
    expect(reads).not.toHaveBeenCalled();
    expect(test.sends).toBe(1);
    expect(test.store.creates).toBe(4);
    const exposed = JSON.stringify({ results, rows });
    const privateReply = z.object({ id_token: z.string() }).parse(JSON.parse(test.responseText));
    const canaries = ['result-canary', 'refresh-canary', 'provider-name-canary',
      privateReply.id_token, test.responseText];
    for (const canary of canaries) {
      const hash = createHash('sha256');
      hash.update(canary);
      const digest = hash.digest('hex');
      expect(exposed).not.toContain(canary);
      expect(exposed).not.toContain(digest);
    }
    const malformed = structuredClone(rows);
    malformed[1]!.event.type = 'connection.revoked';
    expect(foldConnection(malformed).data).toBeUndefined();
    expect(foldConnection(rows.slice(2)).data).toBeUndefined();
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it('confirms one exact OAuth generation and recovers its receipt after consent expiry',
  confirmsOneGeneration);

type ConfirmationIdentity = { issuer: string; subject: string } | undefined;
async function refusesConfirmation(change: string) {
  const test = await exchangeFixture('valid', true);
  try {
    const original = await test.run();
    let evidence: typeof original & { verifiedIdentity?: ConfirmationIdentity } = original;
    if (change === 'account') {
      evidence = { ...original,
        verifiedIdentity: { issuer: test.configuration.issuer, subject: 'other-account' } };
    } else if (change === 'profile') {
      test.command.profileId = 'another-profile';
    } else if (change === 'uid') {
      test.store.secret.metadata.uid = 'replaced';
    } else if (change === 'version') {
      test.store.secret.metadata.resourceVersion = '2';
    } else if (change === 'expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(test.started.appendUntil);
    } else if (change === 'key') {
      // Keep the key valid, so only the original configuration binding can refuse restart.
      test.configuration.identityVerification!.publicKey += '\n';
      expect(await test.run(true)).toEqual({ status: 'unknown' });
    } else if (change === 'stage') {
      vi.spyOn(test.custody, 'stage').mockRejectedValue(new Error('result-canary'));
    } else {
      await changeConsentAccess(test, change);
    }
    expect(await confirmAccount(test, evidence)).toEqual({ status: 'unknown' });
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(2);
    expect(foldConnection(rows).data).toBeUndefined();
    expect(test.sends).toBe(1);
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it.each(['account', 'profile', 'uid', 'version', 'expiry', 'key', 'stage', 'removed',
  'rejoined', 'configuration', 'disabled'])(
  'refuses OAuth confirmation with changed %s', refusesConfirmation);

async function refusesConfirmationPublication(change: string) {
  const test = await exchangeFixture('valid', true);
  try {
    const evidence = await test.run();
    const append = events.store.append.bind(events.store);
    async function changed(command: AppendCommand) {
      fault.mockRestore();
      await changeConsentAccess(test, change);
      return append(command);
    }
    const fault = vi.spyOn(events.store, 'append').mockImplementationOnce(changed);
    expect(await confirmAccount(test, evidence)).toEqual({ status: 'unknown' });
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(2);
    expect(foldConnection(rows).data).toBeUndefined();
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it.each(['removed', 'rejoined', 'configuration', 'policy', 'disabled'])(
  'refuses OAuth confirmation when %s changes at publication', refusesConfirmationPublication);

async function recoversConfirmationReply() {
  const test = await exchangeFixture('valid', true);
  try {
    const evidence = await test.run();
    const append = events.store.append.bind(events.store);
    async function loseReply(command: AppendCommand): Promise<never> {
      await append(command);
      throw new Error('result-canary');
    }
    vi.spyOn(events.store, 'append').mockImplementationOnce(loseReply);
    expect(await confirmAccount(test, evidence)).toEqual({ status: 'unknown' });
    expect(await confirmAccount(test, undefined)).toMatchObject({
      status: 'saved', generation: 1, callsAvailable: false,
    });
    expect(test.store.creates).toBe(4);
    expect(test.sends).toBe(1);
    expect(await history(events.store, test.subject, 'test')).toHaveLength(3);
  } finally {
    vi.restoreAllMocks();
    await test.providerFixture.close();
  }
}
it('recovers a lost OAuth activation reply without staging or exchanging again',
  recoversConfirmationReply);

async function refusesUnsignedAndForeignEvidence() {
  const unsigned = await exchangeFixture();
  const verified = await exchangeFixture('valid', true);
  try {
    const unsignedEvidence = await unsigned.run();
    const foreignEvidence = await verified.run();
    expect(await confirmAccount(unsigned, unsignedEvidence)).toEqual({ status: 'unknown' });
    expect(await confirmAccount(unsigned, foreignEvidence)).toEqual({ status: 'unknown' });
    expect(await history(events.store, unsigned.subject, 'test')).toHaveLength(2);
    expect(unsigned.store.creates).toBe(3);
  } finally {
    await unsigned.providerFixture.close();
    await verified.providerFixture.close();
  }
}
it('refuses unsigned and another original attempt as OAuth confirmation evidence',
  refusesUnsignedAndForeignEvidence);

async function blocksRetiredPrivateReads(attempt: boolean) {
  const test = await fixture();
  const input: ConnectionStage = { ...stage, appendUntil: Date.now() + 60_000 };
  if (attempt) {
    input.attemptId = input.operationId;
    input.attemptDigest = 'a'.repeat(64);
  }
  const material = '{"refresh_token":"retired-refresh-canary"}';
  const saved = await test.custody.stage(input, material);
  expect(saved.status).toBe('staged');
  test.failDeletes(true);
  expect(await test.custody.retire(input, saved.identity!)).toEqual({ status: 'unknown' });
  const restarted = test.restart();
  expect(await restarted.readAttempt(input, saved.identity!)).toBeUndefined();
  expect(await restarted.readRefreshMaterial(input, saved.identity!)).toBeUndefined();
  expect(test.secrets.size).toBe(1);
  test.failDeletes(false);
  expect(await restarted.retire(input, saved.identity!)).toEqual({ status: 'deleted' });
  expect(test.secrets.size).toBe(0);
}
it.each([false, true])('refuses retired private reads while deletion waits, attempt=%s',
  blocksRetiredPrivateReads);

async function revokeOAuth(test: Awaited<ReturnType<typeof refreshFixture>>,
  input: typeof test.input = { ...test.input, changeRef: 'revoke-first' },
  actorId = test.session.userId, db = pgDb(storage.queue)) {
  const { revokePersonalOAuth } = await import('@opencrane/tools-accounts/oauth/revoke');
  return revokePersonalOAuth(events.store, consentBinding, actorId, input, db);
}

async function revokesOAuthOnce(failure: string) {
  const test = await refreshFixture();
  try {
    const append = events.store.append.bind(events.store);
    async function loseReply(command: AppendCommand): Promise<never> {
      await append(command);
      throw new Error('refresh-canary');
    }
    if (failure === 'lost append reply') {
      vi.spyOn(events.store, 'append').mockImplementationOnce(loseReply);
      await expect(revokeOAuth(test)).rejects.toThrow(/^OAuth revoke unavailable$/u);
    }
    const competing = { ...test.input, changeRef: 'another-revoke' };
    const results = await Promise.all([revokeOAuth(test), revokeOAuth(test, competing)]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({ status: 'revoked', generation: 1, callsAvailable: false });
    vi.spyOn(Date, 'now').mockReturnValue(test.dueAt + 600_000);
    expect(await revokeOAuth(test)).toEqual(results[0]);
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(4);
    expect(rows[3]!.event.type).toBe('connection.revoked');
    expect(foldConnection(structuredClone(rows)).data).toBeUndefined();
    expect(await test.start()).toEqual({ status: 'unknown' });
    expect(test.refreshSends).toBe(0);
    expect(test.store.creates).toBe(4);
    expect(test.store.deletes).toBe(0);
    expect(JSON.stringify({ rows, results })).not.toMatch(/result-canary|refresh-canary/);
  } finally {
    await test.close();
  }
}
it.each(['none', 'lost append reply'])(
  'revokes one OAuth generation under competing callers after %s', revokesOAuthOnce);

async function cancelsClaimedOAuthRefresh() {
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    expect(claim.status).toBe('claimed');
    const append = events.store.append.bind(events.store);
    let pending: ReturnType<typeof sendRefresh> | undefined;
    async function race(command: AppendCommand) {
      const event = z.object({ type: z.string() }).parse(command.event);
      if (event.type === 'connection.revoked') {
        pending = sendRefresh(test, claim);
      }
      return append(command);
    }
    vi.spyOn(events.store, 'append').mockImplementation(race);
    expect(await revokeOAuth(test)).toMatchObject({ status: 'revoked' });
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    const input = { ...test.input, changeRef: 'revoke-first' };
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: 'completed' });
    expect(test.revocations).toHaveLength(2);
    expect(test.store.secrets.size).toBe(0);
    expect(pending).toBeDefined();
    expect(await pending).toEqual({ status: 'unknown' });
    expect(await sendRefresh(test, claim)).toEqual({ status: 'unknown' });
    expect(await saveRefresh(test, claim)).toEqual({ status: 'unknown' });
    expect(test.refreshSends).toBe(0);
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(6);
    expect(rows[5]!.event.type).toBe('connection.revoked');
    expect(foldConnection(rows).refreshClaim).toBeUndefined();
  } finally {
    await test.close();
  }
}
it('cancels a claimed OAuth refresh waiting behind the revoke without sending',
  cancelsClaimedOAuthRefresh);

async function checksOAuthRevokeAccessOnce(outcome: string) {
  const test = await refreshFixture();
  try {
    const read = events.store.readStream.bind(events.store);
    const client = new OpenFgaClient(consentBinding);
    const check = client.check.bind(client);
    let prepared = false;
    let checks = 0;
    let denied = false;
    async function* prepare(subject: string, from?: number, deadline?: number) {
      if (subject === test.subject) {
        prepared = true;
        if (outcome === 'failed history') {
          throw new Error('refresh-canary');
        }
        if (outcome === 'missing history') {
          return;
        }
      }
      yield* read(subject, from, deadline);
    }
    async function permission(...args: Parameters<typeof check>) {
      if (args[0].relation === 'member') {
        checks += 1;
        expect(prepared).toBe(true);
        if (denied) {
          throw new Error('refresh-canary');
        }
      }
      const result = await check(...args);
      if (args[0].relation === 'member' && outcome === 'denied permission') {
        denied = true;
        return { ...result, allowed: false };
      }
      return result;
    }
    vi.spyOn(events.store, 'readStream').mockImplementation(prepare);
    vi.spyOn(OpenFgaClient.prototype, 'check').mockImplementation(permission);
    const writes = vi.spyOn(events.store, 'append');
    const input = { ...test.input };
    if (outcome === 'stale revision') {
      input.expectedSequence++;
    }
    if (outcome === 'success') {
      expect(await revokeOAuth(test, input)).toMatchObject({ status: 'revoked' });
      expect(writes).toHaveBeenCalledTimes(1);
    } else {
      const pending = revokeOAuth(test, input);
      if (outcome === 'denied permission') {
        await expect(pending).rejects.toBeInstanceOf(MemberAccessRefused);
      } else {
        await expect(pending).rejects.toThrow(/^OAuth revoke unavailable$/u);
      }
      expect(writes).not.toHaveBeenCalled();
    }
    expect(checks).toBe(1);
  } finally {
    await test.close();
  }
}
it.each(['success', 'failed history', 'missing history', 'stale revision', 'denied permission'])(
  'checks OAuth revoke access once after %s', checksOAuthRevokeAccessOnce);

async function refusesOAuthRevoke(change: string) {
  const test = await refreshFixture();
  try {
    const input = { ...test.input };
    let actorId = test.session.userId;
    let db = pgDb(storage.queue);
    if (change === 'removed' || change === 'removed with failed history') {
      await changeConsentAccess(test, 'removed');
    } else if (change === 'another member' || change === 'admin') {
      actorId = `other-${actorId}`;
      const role = change === 'admin' ? 'admin' : 'member';
      const joined = envelope('test', `member-${actorId}`, 'member.joined', {
        memberId: actorId, role, email: 'other@example.test', displayName: 'Other',
      });
      await events.seed([joined]);
      await memberAuthorisation(consentBinding).handler.handle(joined, pgDb(storage.queue));
    } else if (change === 'generation') {
      input.expectedGeneration++;
    } else if (change === 'installation') {
      input.connectionId = 'another-installation';
    } else if (change === 'reused reference') {
      input.changeRef = test.command.changeRef;
    }
    if (change === 'removed with failed history') {
      const read = events.store.readStream.bind(events.store);
      async function* unavailable(subject: string, from?: number, deadline?: number) {
        if (subject === test.subject) {
          throw new Error('refresh-canary');
        }
        yield* read(subject, from, deadline);
      }
      vi.spyOn(events.store, 'readStream').mockImplementation(unavailable);
      async function failedRelease<Result>(_name: string,
        work: (db: Db) => Promise<Result>): Promise<never> {
        await work(db);
        throw new Error('refresh-canary');
      }
      db = { ...db, lock: failedRelease };
    }
    const writes = vi.spyOn(events.store, 'append');
    const pending = revokeOAuth(test, input, actorId, db);
    const refusal = ['removed', 'removed with failed history', 'another member', 'admin'];
    if (refusal.includes(change)) {
      await expect(pending).rejects.toBeInstanceOf(MemberAccessRefused);
    } else {
      await expect(pending).rejects.toThrow(/^OAuth revoke unavailable$/u);
    }
    expect(writes).not.toHaveBeenCalled();
    expect(test.refreshSends).toBe(0);
  } finally {
    await test.close();
  }
}
it.each(['removed', 'removed with failed history', 'another member', 'admin',
  'generation', 'installation', 'reused reference'])(
  'refuses OAuth revoke for %s without exposing the account', refusesOAuthRevoke);

async function retainsOAuthForRevokeWorker() {
  const test = await refreshFixture();
  try {
    await revokeOAuth(test);
    const rows = await history(events.store, test.subject, 'test');
    const db = pgDb(storage.queue);
    const custody = test.store.restart();
    const cleanup = connectionCleanupHandler(events.store, db, custody, 'test');
    await expect(cleanup.handle(rows[3]!.event, db)).resolves.toBeUndefined();
    const scanned = await reconcileConnectionPage(events.store, db, custody, 'test');
    expect(scanned).toMatchObject({ status: 'scanned', deleted: 0 });
    expect(test.store.deletes).toBe(0);
    expect(test.store.secrets.size).toBe(4);
    await changeConsentAccess(test, 'removed');
    await expect(revokeOAuth(test)).rejects.toBeInstanceOf(MemberAccessRefused);
    expect(await history(events.store, test.subject, 'test')).toEqual(rows);
  } finally {
    await test.close();
  }
}
it('retains private OAuth copies for the separate provider revoke worker',
  retainsOAuthForRevokeWorker);

async function checksRevokePublication(change: string) {
  const test = await refreshFixture();
  try {
    const append = events.store.append.bind(events.store);
    async function beforeAppend(command: AppendCommand) {
      if (change === 'membership') {
        const removed = envelope('test', `member-${test.session.userId}`, 'member.removed', {
          memberId: test.session.userId, removedBy: 'admin',
        });
        await append({ event: removed,
          expectedSequence: await events.store.head(removed.subject) });
      } else if (change === 'deadline') {
        vi.spyOn(performance, 'now').mockReturnValue(command.deadline! + 1);
      } else {
        const activity = envelope('test', 'conversation-unrelated', 'conversation.created', {
          conversationId: 'unrelated', assistantId: 'assistant', createdBy: test.session.userId,
        });
        await append({ event: activity, expectedSequence: 0 });
      }
      return append(command);
    }
    vi.spyOn(events.store, 'append').mockImplementationOnce(beforeAppend);
    if (change === 'unrelated activity') {
      expect(await revokeOAuth(test)).toMatchObject({ status: 'revoked' });
    } else {
      await expect(revokeOAuth(test)).rejects.toThrow(/^OAuth revoke unavailable$/u);
      expect(await history(events.store, test.subject, 'test')).toHaveLength(3);
    }
  } finally {
    await test.close();
  }
}
it.each(['membership', 'deadline', 'unrelated activity'])(
  'checks OAuth revoke publication after %s', checksRevokePublication);

async function refusesChangedRevokeReadback(field: string) {
  const test = await refreshFixture();
  try {
    await revokeOAuth(test);
    const read = events.store.readStream.bind(events.store);
    async function* altered(subject: string, from?: number, deadline?: number) {
      for await (const row of read(subject, from, deadline)) {
        if (subject !== test.subject || row.event.type !== 'connection.revoked') {
          yield row;
          continue;
        }
        const changed = structuredClone(row);
        if (field === 'principal') {
          changed.event.principal = { kind: 'human', id: 'another-member' };
        } else if (field === 'payload') {
          changed.event.data = { ...connectionRevokedDataSchema.parse(row.event.data),
            expectedSequence: 0 };
        } else {
          changed.event.id = 'another-operation';
        }
        yield changed;
      }
    }
    vi.spyOn(events.store, 'readStream').mockImplementation(altered);
    const writes = vi.spyOn(events.store, 'append');
    await expect(revokeOAuth(test)).rejects.toThrow(/^OAuth revoke unavailable$/u);
    expect(writes).not.toHaveBeenCalled();
  } finally {
    await test.close();
  }
}
it.each(['principal', 'payload', 'id'])(
  'refuses OAuth revoke recovery with a changed %s', refusesChangedRevokeReadback);

async function revokesAfterOAuthRefresh(progress: string) {
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    if (progress === 'saved') {
      expect(await saveRefresh(test, claim)).toMatchObject({ status: 'saved', generation: 2 });
    } else {
      expect(await sendRefresh(test, claim)).toMatchObject({ status: 'verified' });
    }
    const before = await history(events.store, test.subject, 'test');
    const input = { ...test.input, changeRef: 'revoke-after-refresh' };
    if (progress === 'saved') {
      input.expectedSequence = before.at(-1)!.sequence;
      input.expectedGeneration = 2;
      await expect(revokeOAuth(test)).rejects.toThrow(/^OAuth revoke unavailable$/u);
    }
    const result = await revokeOAuth(test, input);
    expect(result).toMatchObject({ status: 'revoked', generation: input.expectedGeneration });
    expect(await revokeOAuth(test, input)).toEqual(result);
    await saveRefresh(test, claim);
    expect(await test.start(input)).toEqual({ status: 'unknown' });
    const after = await history(events.store, test.subject, 'test');
    expect(after).toHaveLength(before.length + 1);
    expect(after.at(-1)!.event.type).toBe('connection.revoked');
    expect(test.refreshSends).toBe(1);
  } finally {
    await test.close();
  }
}
it.each(['saved', 'verified'])(
  'revokes the current OAuth generation after a refresh reply is %s', revokesAfterOAuthRefresh);


async function finishesProviderRevoke(removed: boolean) {
  const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
  const test = await refreshFixture();
  try {
    await revokeOAuth(test);
    if (removed) {
      await changeConsentAccess(test, 'removed');
      await expect(revokeOAuth(test)).rejects.toThrow(/^OAuth revoke refused$/u);
    }
    async function finish() {
      return finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
        test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network);
    }
    const results = await Promise.all([finish(), finish()]);
    // Allow a busy caller to retry after the bounded profile lock wait.
    expect(results).toContainEqual({ status: 'completed' });
    expect(await finish()).toEqual({ status: 'completed' });
    expect(test.revocations).toHaveLength(2);
    expect(Object.fromEntries(test.revocations[0]!)).toEqual({ client_id: 'fixture',
      token: 'refresh-canary', token_type_hint: 'refresh_token' });
    expect(Object.fromEntries(test.revocations[1]!)).toEqual({ client_id: 'fixture',
      token: 'result-canary', token_type_hint: 'access_token' });
    expect(test.tokenIsValid('refresh-canary')).toBe(false);
    expect(test.tokenIsValid('result-canary')).toBe(false);
    expect(test.store.secrets.size).toBe(0);
    expect(await test.start()).toEqual({ status: 'unknown' });
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(4);
    expect(JSON.stringify({ results, rows })).not.toMatch(/canary/);
  } finally {
    await test.close();
  }
}
it.each([false, true])(
  'finishes one provider revoke under racing workers and retires every copy, removed=%s',
  finishesProviderRevoke);

async function revokesAccessOnlyAccount() {
  const test = await refreshFixture('no-refresh');
  try {
    await revokeOAuth(test);
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.custody, test.input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: 'completed' });
    expect(test.revocations).toHaveLength(1);
    expect(Object.fromEntries(test.revocations[0]!)).toEqual({ client_id: 'fixture',
      token: 'result-canary', token_type_hint: 'access_token' });
    expect(test.store.secrets.size).toBe(0);
  } finally {
    await test.close();
  }
}
it('revokes an access-only OAuth account at the provider and retires its copies',
  revokesAccessOnlyAccount);

async function recoversProviderRevoke(failure: string) {
  const test = await refreshFixture();
  try {
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    await revokeOAuth(test);
    const lostProviderReply = failure.startsWith('provider reply');
    if (lostProviderReply) {
      test.loseRevokeReply();
      test.store.failDeletes(failure === 'provider reply and delete');
    } else if (failure === 'delete') {
      test.store.failDeletes(true);
    } else {
      const revoke = test.custody.revokeOnce.bind(test.custody);
      async function loseReply(...args: Parameters<typeof revoke>): Promise<never> {
        await revoke(...args);
        throw new Error('refresh-canary', { cause: new Error('result-canary') });
      }
      vi.spyOn(test.custody, 'revokeOnce').mockImplementationOnce(loseReply);
    }
    async function finish(custody = test.custody) {
      return finishPersonalOAuthRevoke(events.store, 'test', custody, test.input,
        test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network);
    }
    expect(await finish()).toEqual({ status: 'unknown' });
    await changeConsentAccess(test, 'removed');
    await expect(revokeOAuth(test)).rejects.toThrow(/^OAuth revoke refused$/u);
    const restarted = test.store.restart();
    const page = await restarted.candidates();
    expect(page.status).toBe('listed');
    for (const stage of page.stages ?? []) {
      const copy = await restarted.recover(stage);
      expect(await restarted.readAttempt(stage, copy.identity!)).toBeUndefined();
      expect(await restarted.readRefreshMaterial(stage, copy.identity!)).toBeUndefined();
    }
    test.store.failDeletes(false);
    const expected = { status: lostProviderReply ? 'unknown' : 'completed' };
    expect(await finish(restarted)).toEqual(expected);
    expect(await finish(test.store.restart())).toEqual(expected);
    expect(test.revocations).toHaveLength(lostProviderReply ? 1 : 2);
    expect(test.store.secrets.size).toBe(0);
    const rows = await history(events.store, test.subject, 'test');
    expect(rows).toHaveLength(4);
    const journal: string[] = [];
    for (const name of await readdir(test.store.directory)) {
      journal.push(await readFile(`${test.store.directory}/${name}`, 'utf8'));
    }
    expect(JSON.stringify({ rows, expected, journal })).not.toMatch(/canary/);
  } finally {
    await test.close();
  }
}
it.each(['provider reply', 'provider reply and delete', 'saved reply', 'delete'])(
  'recovers OAuth revoke after lost %s and member removal without another provider call',
  recoversProviderRevoke);

async function retiresAllOAuthGenerations(progress: string) {
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    if (progress === 'saved') {
      expect(await saveRefresh(test, claim)).toMatchObject({ status: 'saved', generation: 2 });
      const rows = await history(events.store, test.subject, 'test');
      test.input.expectedSequence = rows.at(-1)!.sequence;
      test.input.expectedGeneration = 2;
    } else {
      expect(await sendRefresh(test, claim)).toMatchObject({ status: 'verified' });
    }
    const privateCopies = test.store.secrets.size;
    expect(test.tokenIsValid('refresh-canary')).toBe(false);
    expect(test.tokenIsValid('result-canary')).toBe(true);
    test.input.changeRef = 'revoke-after-refresh';
    await revokeOAuth(test, test.input);
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: 'completed' });
    expect(test.store.secrets.size).toBe(0);
    expect(test.tokenIsValid('next-refresh-canary')).toBe(false);
    expect(test.tokenIsValid('next-access-canary')).toBe(false);
    expect(test.tokenIsValid('result-canary')).toBe(false);
    expect(privateCopies).toBe(5);
    expect(test.revocations).toHaveLength(3);
    expect(test.revocations[0]!.get('token')).toBe('next-refresh-canary');
    expect(test.revocations[1]!.get('token')).toBe('next-access-canary');
    expect(test.revocations[2]!.get('token')).toBe('result-canary');
    expect(await sendRefresh(test, claim)).toEqual({ status: 'unknown' });
    expect(test.refreshSends).toBe(1);
  } finally {
    await test.close();
  }
}
it.each(['saved', 'verified'])(
  'retires all OAuth generations and the %s refresh reply after provider revoke',
  retiresAllOAuthGenerations);

async function requiresSavedRevoke(change: string) {
  const test = await refreshFixture();
  try {
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    if (change !== 'missing revoke') {
      await revokeOAuth(test);
    }
    const input = { ...test.input };
    if (change === 'wrong generation') {
      input.expectedGeneration++;
    } else if (change === 'wrong member') {
      input.userId = 'another-member';
    } else if (change === 'configuration') {
      test.configuration.revocationEndpoint = 'https://other.example.test/revoke';
    }
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.custody, input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: 'unknown' });
    expect(test.revocations).toHaveLength(0);
    expect(test.store.secrets.size).toBe(change === 'configuration' ? 0 : 4);
  } finally {
    await test.close();
  }
}
it.each(['missing revoke', 'wrong generation', 'wrong member', 'configuration'])(
  'refuses provider revocation for %s without disclosing private data', requiresSavedRevoke);

async function scopesRevokeRetirement(damaged: boolean) {
  const test = await refreshFixture();
  try {
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    const copy = { ...stage, siloId: 'test', userId: test.session.userId,
      serverId: test.input.serverId, profileId: test.input.profileId };
    for (let index = 0; index < 26; index++) {
      const abandoned = { ...copy, operationId: `abandoned-${index}`, generation: index + 2 };
      await test.custody.stage(abandoned,
        '{"access_token":"abandoned-canary","refresh_token":"abandoned-refresh-canary"}');
    }
    if (damaged) {
      test.store.secret.data.token = Buffer.from('corrupt-canary').toString('base64');
    }
    const revoked = await revokeOAuth(test);
    const later = { ...copy, operationId: 'later-profile', generation: 28,
      expectedSequence: revoked.sequence };
    const laterCopy = await test.custody.stage(later, material);
    const foreign = await test.custody.stage(stage, material);
    expect(laterCopy.status).toBe('staged');
    expect(foreign.status).toBe('staged');
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: damaged ? 'unknown' : 'completed' });
    expect(test.store.secrets.size).toBe(damaged ? 3 : 2);
    expect(test.store.secrets.has(laterCopy.identity!.reference)).toBe(true);
    expect(test.store.secrets.has(foreign.identity!.reference)).toBe(true);
    expect(test.revocations).toHaveLength(2);
  } finally {
    await test.close();
  }
}
it.each([false, true])(
  'retires every page without touching later or foreign copies, damaged=%s', scopesRevokeRetirement);

async function refusesUnresolvedRefreshRevoke() {
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    test.setRefreshMode('lost');
    expect(await sendRefresh(test, claim)).toEqual({ status: 'unknown' });
    test.input.changeRef = 'revoke-after-lost-refresh';
    await revokeOAuth(test, test.input);
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    async function finish() {
      return finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
        test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network);
    }
    expect(await finish()).toEqual({ status: 'unknown' });
    expect(await finish()).toEqual({ status: 'unknown' });
    expect(test.revocations).toHaveLength(0);
    expect(test.store.secrets.size).toBe(0);
  } finally {
    await test.close();
  }
}
it('keeps provider revoke unknown when a refresh reply cannot be recovered',
  refusesUnresolvedRefreshRevoke);

async function refusesMissingUnexpiredAccess() {
  const test = await refreshFixture();
  try {
    await test.start();
    expect(await saveRefresh(test, await claimRefresh(test)))
      .toMatchObject({ status: 'saved', generation: 2 });
    for (const [name, secret] of test.store.secrets) {
      const contents = Buffer.from(secret.data.token, 'base64').toString();
      if (contents === '{"access_token":"result-canary"}') {
        test.store.secrets.delete(name);
      }
    }
    const rows = await history(events.store, test.subject, 'test');
    test.input.expectedSequence = rows.at(-1)!.sequence;
    test.input.expectedGeneration = 2;
    test.input.changeRef = 'revoke-missing-old-access';
    await revokeOAuth(test);
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: 'unknown' });
    expect(test.revocations).toHaveLength(0);
    expect(test.tokenIsValid('result-canary')).toBe(true);
    expect(test.store.secrets.size).toBe(0);
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
      test.loader.loadConfiguration, pgDb(storage.queue), test.providerFixture.network))
      .toEqual({ status: 'unknown' });
    expect(test.revocations).toHaveLength(0);
  } finally {
    await test.close();
  }
}
it('refuses revoke completion when an unexpired older access token is missing',
  refusesMissingUnexpiredAccess);

async function expiresRetainedAccess(removed: boolean) {
  const test = await refreshFixture();
  try {
    await test.start();
    expect(await saveRefresh(test, await claimRefresh(test)))
      .toMatchObject({ status: 'saved', generation: 2 });
    const rows = await history(events.store, test.subject, 'test');
    test.input.expectedSequence = rows.at(-1)!.sequence;
    test.input.expectedGeneration = 2;
    test.input.changeRef = 'revoke-after-access-expiry';
    await revokeOAuth(test);
    if (removed) {
      await changeConsentAccess(test, 'removed');
    }
    const custody = test.store.restart();
    const db = pgDb(storage.queue);
    const savedRows = await history(events.store, test.subject, 'test');
    vi.spyOn(Date, 'now').mockReturnValue(test.dueAt + 29_999);
    expect(await reconcileConnectionPage(events.store, db, custody, 'test'))
      .toMatchObject({ status: 'scanned', deleted: 0 });
    expect(test.store.secrets.size).toBe(5);
    vi.spyOn(Date, 'now').mockReturnValue(test.dueAt + 30_000);
    test.store.failDeletes(true);
    expect(await reconcileConnectionPage(events.store, db, custody, 'test'))
      .toMatchObject({ status: 'scanned', deleted: 0 });
    expect(test.store.secrets.size).toBe(5);
    test.store.failDeletes(false);
    expect(await reconcileConnectionPage(events.store, db, test.store.restart(), 'test'))
      .toMatchObject({ status: 'scanned', deleted: 1 });
    expect(test.store.secrets.size).toBe(4);
    expect(await reconcileConnectionPage(events.store, db, test.store.restart(), 'test'))
      .toMatchObject({ status: 'scanned', deleted: 0 });
    expect(test.revocations).toHaveLength(0);
    expect(await history(events.store, test.subject, 'test')).toEqual(savedRows);
    const { finishPersonalOAuthRevoke } = await import('@opencrane/tools-accounts/testing/revoke');
    expect(await finishPersonalOAuthRevoke(events.store, 'test', test.store.restart(), test.input,
      test.loader.loadConfiguration, db, test.providerFixture.network))
      .toEqual({ status: 'completed' });
    expect(test.revocations).toHaveLength(2);
    expect(test.revocations[0]!.get('token')).toBe('next-refresh-canary');
    expect(test.revocations[1]!.get('token')).toBe('next-access-canary');
    expect(test.store.secrets.size).toBe(0);
  } finally {
    await test.close();
  }
}
it.each([false, true])(
  'automatically retires retained access at its exact expiry after restart, removed=%s',
  expiresRetainedAccess);

async function companyFixture(enable = true, accountMode = 'company', withTools = false) {
  const store = await fixture();
  const candidateNumber = nextCandidate();
  const userId = `custodian${candidateNumber}`;
  const serverId = `company${candidateNumber}`;
  const joined = envelope('test', `member-${userId}`, 'member.joined', {
    memberId: userId, role: 'admin', email: `${userId}@example.test`, displayName: userId,
  });
  await events.seed([joined]);
  await memberAuthorisation(consentBinding).handler.handle(joined, pgDb(storage.queue));
  const setup = oauthFixture(withTools, serverId);
  let registrationRevision = 0;
  for (const row of setup.rows) {
    row.event.silo = 'test';
    const data = savedEventFields.parse(row.event.data);
    if (row.event.type === 'mcp.server_discovered' || row.event.type === 'mcp.server_reviewed') {
      row.event.data = { ...data, accountMode };
    }
    if (row.event.type === 'mcp.server_reviewed') {
      row.event.data = { ...data, accountMode,
        policyRevision: await events.store.head(row.event.subject) };
    }
    await events.seed([row.event]);
    if (row.event.type === 'mcp.server_registered') {
      registrationRevision = await events.store.head(row.event.subject);
    }
  }
  const optIn = { serverId, connectionId: 'install-a', registrationRevision,
    enabled: true, expectedSequence: 0, changeRef: 'enable' };
  let choice = { sequence: 1 };
  if (enable) {
    choice = await changeCompanyOptIn(events.store, consentBinding, userId, optIn);
  }
  const input = { serverId, connectionId: 'install-a', profileId: 'company-profile',
    registrationRevision, optInRevision: choice.sequence, changeRef: 'create',
    expectedSequence: 0, appendUntil: Date.now() + 60_000 };
  const subject = `connection-company:${serverId}:${input.profileId}`;
  const database = pgDb(storage.queue);
  function waitForLock<Result>(name: string, work: (db: Db) => Promise<Result>) {
    return database.lock!(name, work);
  }
  const db = { ...database, lock: waitForLock };
  async function save(raw: unknown = input, supplied = material, binding = consentBinding,
    actorId = userId) {
    return saveCompanyBearerConnection(events.store, binding, actorId,
      store.custody, raw, supplied, db);
  }
  async function rows() {
    return history(events.store, subject, 'test');
  }
  async function disable() {
    return changeCompanyOptIn(events.store, consentBinding, userId,
      { ...optIn, enabled: false, expectedSequence: choice.sequence, changeRef: 'disable' });
  }
  async function removeAdmin() {
    const removed = envelope('test', `member-${userId}`, 'member.removed', {
      memberId: userId, removedBy: 'owner',
    });
    await events.seed([removed]);
  }
  return { store, userId, input, subject, save, rows, disable, removeAdmin, db };
}
async function savesCompany() {
  const test = await companyFixture();
  const before = await events.store.head();
  const attempts = [test.save(), test.save()];
  const saved = await Promise.all(attempts);
  expect(saved[0]).toEqual(saved[1]);
  expect(saved[0]).toMatchObject({ status: 'saved_unverified', generation: 1 });
  expect(test.store.creates).toBe(1);
  expect(await events.store.head()).toBe(before + 1);
  const rows = await test.rows();
  const rebuilt = foldCompanyConnection(rows);
  expect(rebuilt).toMatchObject({ status: 'saved_unverified', data: {
    siloId: 'test', custodianId: test.userId,
    activation: { ownerKind: 'company', purpose: 'company', generation: 1 },
  } });
  expect(foldConnection(rows).status).toBe('unavailable');
  const personal = { action: 'rotate' as const, serverId: test.input.serverId,
    connectionId: test.input.connectionId, profileId: test.input.profileId,
    changeRef: 'adopt', expectedSequence: rows[0]!.sequence, expectedGeneration: 1,
    appendUntil: test.input.appendUntil };
  await expect(saveBearerConnection(events.store, consentBinding, test.userId,
    test.store.custody, personal, material, test.db)).rejects.toThrow();
  const page = await test.store.custody.candidates();
  const candidate = page.stages![0]!;
  const stored = await test.store.custody.recover(candidate);
  expect(await test.store.custody.readRefreshMaterial(candidate, stored.identity!)).toBeUndefined();
  expect(await test.store.custody.readRevocationMaterial(candidate, stored.identity!)).toBeUndefined();
  expect(await reconcileConnectionStage(events.store, test.db, test.store.custody, candidate))
    .toEqual({ status: 'retained' });
  expect(JSON.stringify([rows, saved]).includes(material)).toBe(false);
  test.store.fail();
  expect(foldCompanyConnection(rows)).toEqual(rebuilt);
}
it('saves one silo-owned company generation without granting or selecting it', savesCompany);

async function companyPreparationRefusal(failedHistory: boolean, failedRelease: boolean,
  rotation = false) {
  const test = rotation ? await companyRotationFixture() : await companyFixture();
  const read = events.store.readStream.bind(events.store);
  async function* removeDuringHistory(subject: string, from?: number, deadline?: number) {
    if (subject === test.subject) {
      historyFault.mockRestore();
      await test.removeAdmin();
      if (failedHistory) {
        throw new Error(material);
      }
    }
    yield* read(subject, from, deadline);
  }
  const lock = test.db.lock;
  async function failRelease<Result>(name: string, work: (db: Db) => Promise<Result>) {
    await lock(name, work);
    throw new Error(material);
  }
  const historyFault = vi.spyOn(events.store, 'readStream');
  historyFault.mockImplementation(removeDuringHistory);
  if (failedRelease) {
    vi.spyOn(test.db, 'lock').mockImplementation(failRelease);
  }
  try {
    await expect(test.save()).rejects.toBeInstanceOf(MemberAccessRefused);
    expect(test.store.creates).toBe(rotation ? 1 : 0);
    expect(await test.rows()).toHaveLength(rotation ? 1 : 0);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([[false, false], [true, false], [false, true], [true, true]])(
  'preserves company removal refusal with failed history=%s and failed release=%s',
  companyPreparationRefusal);

async function companyPermissionOnce(outcome: string, rotation = false) {
  const test = rotation ? await companyRotationFixture()
    : await companyFixture(outcome !== 'missing opt-in');
  let original;
  if (outcome === 'retry') {
    original = await test.save();
  }
  const read = events.store.readStream.bind(events.store);
  async function* failHistory(subject: string, from?: number, deadline?: number) {
    if (subject === test.subject) {
      throw new Error(material);
    }
    yield* read(subject, from, deadline);
  }
  if (outcome === 'failed history') {
    vi.spyOn(events.store, 'readStream').mockImplementation(failHistory);
  }
  const client = new OpenFgaClient(consentBinding);
  const check = client.check.bind(client);
  let permissionChecks = 0;
  async function permission(...args: Parameters<typeof check>) {
    if (args[0].relation === 'admin') {
      permissionChecks += 1;
      if (permissionChecks > 1) {
        throw new Error(material);
      }
    }
    return check(...args);
  }
  vi.spyOn(OpenFgaClient.prototype, 'check').mockImplementation(permission);
  const writes = vi.spyOn(events.store, 'append');
  try {
    if (outcome === 'success' || outcome === 'retry') {
      const saved = await test.save();
      expect(saved).toMatchObject({ status: 'saved_unverified', generation: rotation ? 2 : 1 });
      expect(test.store.creates).toBe(rotation ? 2 : 1);
      expect(await test.rows()).toHaveLength(rotation ? 2 : 1);
      if (outcome === 'retry') {
        expect(saved).toEqual(original);
        expect(writes).not.toHaveBeenCalled();
      } else {
        expect(writes).toHaveBeenCalledTimes(1);
      }
    } else {
      await expect(test.save()).rejects.toThrow(/^Company connection unavailable$/u);
      expect(test.store.creates).toBe(rotation ? 1 : 0);
      expect(writes).not.toHaveBeenCalled();
    }
    expect(permissionChecks).toBe(1);
  } finally {
    vi.restoreAllMocks();
  }
}
async function createPermissionOnce(outcome: string) {
  await companyPermissionOnce(outcome);
}
it.each(['success', 'retry', 'failed history', 'missing opt-in'])(
  'makes one company permission decision for %s', createPermissionOnce);

async function refusesCompanyBeforeStage(kind: string) {
  const mode = kind === 'mode' ? 'personal' : 'company';
  const test = await companyFixture(kind !== 'absent', mode);
  let input: unknown = test.input;
  let binding = consentBinding;
  if (kind === 'disabled') {
    await test.disable();
  } else if (kind === 'removed') {
    await test.removeAdmin();
  } else if (kind === 'non-admin') {
    const demoted = envelope('test', `member-${test.userId}`, 'member.role_changed', {
      memberId: test.userId, previousRole: 'admin', newRole: 'member', changedBy: 'owner',
    });
    await events.seed([demoted]);
  } else if (kind === 'silo') {
    binding = { ...binding, silo: 'foreign' };
  } else if (kind !== 'absent') {
    const patches: Record<string, object> = {
      owner: { siloId: 'forged', custodianId: 'forged' }, purpose: { purpose: 'personal' },
      installation: { connectionId: 'wrong' }, server: { serverId: 'wrong' },
      registration: { registrationRevision: 1 }, stale: { optInRevision: 1 },
    };
    input = { ...test.input, ...patches[kind] };
  }
  const pending = test.save(input, material, binding);
  if (kind === 'removed' || kind === 'non-admin') {
    await expect(pending).rejects.toBeInstanceOf(MemberAccessRefused);
  } else {
    await expect(pending).rejects.toThrow('Company connection unavailable');
  }
  expect(test.store.creates).toBe(0);
  expect(await test.rows()).toHaveLength(0);
}
it.each(['mode', 'absent', 'disabled', 'stale', 'non-admin', 'removed', 'silo', 'server',
  'installation', 'registration', 'purpose', 'owner'])(
  'refuses company %s before staging', refusesCompanyBeforeStage);

async function companyStageRace(kind: string, rotation = false) {
  const test = rotation ? await companyRotationFixture() : await companyFixture();
  const stage = test.store.custody.stage.bind(test.store.custody);
  async function changeDuringStage(...args: Parameters<typeof stage>) {
    const result = await stage(...args);
    if (kind === 'admin') {
      await test.removeAdmin();
    } else if (kind === 'registration') {
      const rows = await history(events.store, `mcp-${test.input.serverId}`, 'test');
      const registration = structuredClone(rows[0]!.event);
      registration.id = crypto.randomUUID();
      await events.seed([registration]);
    } else if (kind === 'deadline') {
      vi.spyOn(Date, 'now').mockReturnValue(test.input.appendUntil + 1);
    } else {
      await test.disable();
    }
    return result;
  }
  const fault = vi.spyOn(test.store.custody, 'stage');
  fault.mockImplementationOnce(changeDuringStage);
  await expect(test.save()).rejects.toThrow('Company connection unavailable');
  vi.restoreAllMocks();
  expect(await test.rows()).toHaveLength(rotation ? 1 : 0);
  expect(test.store.creates).toBe(rotation ? 2 : 1);
  expect(test.store.deletes).toBe(0);
}
async function createStageRace(kind: string) {
  await companyStageRace(kind);
}
it.each(['admin', 'opt-in'] as const)('refuses company %s loss while staging', createStageRace);

async function companyRecovery(kind: string) {
  const test = await companyFixture();
  const append = events.store.append.bind(events.store);
  async function loseReply(command: AppendCommand) {
    if (kind !== 'unknown') {
      await append(command);
    }
    return { status: 'unavailable' as const, cause: new Error(material) };
  }
  const fault = vi.spyOn(events.store, 'append');
  fault.mockImplementationOnce(loseReply);
  await expect(test.save()).rejects.toThrow('Company connection unavailable');
  fault.mockRestore();
  expect(test.store.creates).toBe(1);
  expect(test.store.deletes).toBe(0);
  if (kind === 'unknown') {
    expect(foldCompanyConnection(await test.rows()).status).toBe('unavailable');
    return;
  }
  if (kind === 'reply') {
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(test.input.appendUntil + 1);
    try {
      const receipt = await test.save();
      expect(await test.save()).toEqual(receipt);
    } finally {
      clock.mockRestore();
    }
  } else {
    let input = test.input;
    let supplied = material;
    if (kind === 'reference') {
      input = { ...input, changeRef: 'changed' };
    }
    if (kind === 'material') {
      supplied = 'changed-material';
    }
    if (kind === 'uid') {
      test.store.secret.metadata.uid = 'replacement';
    }
    if (kind === 'version') {
      test.store.secret.metadata.resourceVersion = '2';
    }
    await expect(test.save(input, supplied)).rejects.toThrow('Company connection unavailable');
  }
  expect(await test.rows()).toHaveLength(1);
  expect(test.store.creates).toBe(1);
}
it.each(['reply', 'unknown', 'reference', 'material', 'uid', 'version'])(
  'recovers or refuses the exact company generation after %s', companyRecovery);

async function companyCommitRace() {
  const test = await companyFixture();
  const append = events.store.append.bind(events.store);
  async function changeAfterCheck(command: AppendCommand) {
    async function checkAccess() {
      await command.checkAccess!();
      await test.removeAdmin();
    }
    return append({ ...command, checkAccess });
  }
  const fault = vi.spyOn(events.store, 'append');
  fault.mockImplementationOnce(changeAfterCheck);
  try {
    await expect(test.save()).rejects.toThrow('Company connection unavailable');
  } finally {
    fault.mockRestore();
  }
  expect(await test.rows()).toHaveLength(0);
}
it('refuses company authority loss between the final check and publication', companyCommitRace);

async function companyReplayTampering(field: string) {
  const test = await companyFixture();
  await test.save();
  const rows = await test.rows();
  const row = rows[0]!;
  const data = savedEventFields.parse(row.event.data);
  if (field === 'subject' || field === 'silo' || field === 'source') {
    row.event[field] = 'forged';
  } else {
    row.event.data = { ...data, [field]: 'forged' };
  }
  expect(foldCompanyConnection(rows).status).toBe('unavailable');
  expect(foldConnection(rows).status).toBe('unavailable');
}
it.each(['siloId', 'custodianId', 'subject', 'silo', 'source', 'userId'])(
  'refuses company replay with forged %s', companyReplayTampering);

async function companyHistoryDeadline() {
  const test = await companyFixture();
  const read = events.store.readStream.bind(events.store);
  async function* slowHistory(subject: string, from?: number, deadline?: number) {
    if (subject === test.subject) {
      expect(deadline! - performance.now()).toBeGreaterThan(8000);
      await delay(2100);
    }
    yield* read(subject, from, deadline);
  }
  const fault = vi.spyOn(events.store, 'readStream');
  fault.mockImplementation(slowHistory);
  try {
    expect(await test.save()).toMatchObject({ status: 'saved_unverified' });
  } finally {
    fault.mockRestore();
  }
}
it('loads company history before the short authority check', companyHistoryDeadline);

async function companyApprovalReuse() {
  const test = await companyFixture();
  const append = vi.spyOn(events.store, 'append');
  append.mockResolvedValueOnce({ status: 'unavailable', cause: new Error(material) });
  await expect(test.save()).rejects.toThrow('Company connection unavailable');
  append.mockRestore();
  const disabled = await test.disable();
  const choice = { serverId: test.input.serverId, connectionId: test.input.connectionId,
    registrationRevision: test.input.registrationRevision, enabled: true,
    expectedSequence: disabled.sequence, changeRef: 'enable-again' };
  const enabled = await changeCompanyOptIn(events.store, consentBinding, test.userId, choice);
  const changed = { ...test.input, optInRevision: enabled.sequence };
  await expect(test.save(changed)).rejects.toThrow('Company connection unavailable');
  expect(test.store.creates).toBe(1);
  expect(await test.rows()).toHaveLength(0);
}
it('refuses reusing a pending company operation with changed approval', companyApprovalReuse);

async function companyRotationFixture() {
  const test = await companyFixture();
  const original = await test.save();
  const input = { ...test.input, action: 'rotate', changeRef: 'rotate',
    expectedSequence: original.sequence, expectedGeneration: 1 };
  async function save(raw: unknown = input, supplied = 'synthetic-replacement',
    binding = consentBinding, actorId = test.userId) {
    return test.save(raw, supplied, binding, actorId);
  }
  return { ...test, input, save, original };
}
async function rotatesCompanyOnce() {
  await useDuplicateExpiryBroker();
  const test = await companyRotationFixture();
  const before = await events.store.head();
  const attempts = [test.save(), test.save()];
  const saved = await Promise.all(attempts);
  expect(saved[0]).toEqual(saved[1]);
  expect(saved[0]).toMatchObject({ status: 'saved_unverified', generation: 2 });
  expect(await events.store.head()).toBe(before + 1);
  expect(test.store.creates).toBe(2);
  expect(test.store.deletes).toBe(0);
  const rows = await test.rows();
  expect(rows).toHaveLength(2);
  const cleanup = connectionCleanupHandler(events.store, test.db, test.store.custody, 'test');
  await cleanup.handle(rows[1]!.event, test.db);
  expect(test.store.deletes).toBe(0);
  const rebuilt = foldCompanyConnection(rows);
  expect(rebuilt).toMatchObject({ status: 'saved_unverified', data: {
    siloId: 'test', custodianId: test.userId,
    activation: { generation: 2, reason: 'bearer_rotation' },
  } });
  expect(foldConnection(rows).status).toBe('unavailable');
  expect(JSON.stringify([saved, rows])).not.toContain('synthetic-replacement');
  await delay(150);
  expect(await test.save()).toEqual(saved[0]);
  const next = { ...test.input, changeRef: 'next', expectedGeneration: 2,
    expectedSequence: saved[0]!.sequence };
  const third = await test.save(next, 'synthetic-third');
  expect(third.generation).toBe(3);
  expect(await test.save()).toEqual(saved[0]);
  expect(foldCompanyConnection(await test.rows()).data?.activation.generation).toBe(3);
  const reads = vi.spyOn(events.store, 'readStream');
  const stages = vi.spyOn(test.store.custody, 'stage');
  test.store.fail();
  expect(foldCompanyConnection(rows)).toEqual(rebuilt);
  expect(reads).not.toHaveBeenCalled();
  expect(stages).not.toHaveBeenCalled();
  expect(test.store.deletes).toBe(0);
}
it('rotates one company generation once without selecting or releasing it', rotatesCompanyOnce);

async function rotationValidationRefusal(membership: string, invalid: string) {
  const test = await companyRotationFixture();
  if (membership === 'removed') {
    await test.removeAdmin();
  } else if (membership === 'demoted') {
    const demoted = envelope('test', `member-${test.userId}`, 'member.role_changed', {
      memberId: test.userId, previousRole: 'admin', newRole: 'member', changedBy: 'owner',
    });
    await events.seed([demoted]);
  }
  let input = test.input;
  let supplied = 'synthetic-replacement';
  if (invalid === 'generation') {
    input = { ...input, expectedGeneration: 0 };
  } else if (invalid === 'empty material') {
    supplied = '';
  } else {
    supplied = 'x'.repeat(8193);
  }
  const before = await test.rows();
  const permission = vi.spyOn(memberAuthority, 'activeMember');
  const reads = vi.spyOn(events.store, 'readStream');
  const writes = vi.spyOn(events.store, 'append');
  const stages = vi.spyOn(test.store.custody, 'stage');
  function readsMembership(args: Parameters<typeof events.store.readStream>) {
    return args[0] === `member-${test.userId}`;
  }
  try {
    const pending = test.save(input, supplied);
    if (membership === 'admin') {
      await expect(pending).rejects.toThrow(/^Company connection unavailable$/u);
    } else {
      await expect(pending).rejects.toBeInstanceOf(MemberAccessRefused);
      const message = membership === 'removed'
        ? 'Active silo membership required' : 'Owner or Admin required';
      await expect(pending).rejects.toThrow(message);
    }
    expect(permission).toHaveBeenCalledTimes(1);
    const membershipReads = reads.mock.calls.filter(readsMembership);
    expect(membershipReads).toHaveLength(1);
    expect(stages).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    expect(test.store.creates).toBe(1);
    expect(test.store.deletes).toBe(0);
    expect(await test.rows()).toEqual(before);
    expect(foldCompanyConnection(before).status).toBe('saved_unverified');
    expect(foldConnection(before).status).toBe('unavailable');
  } finally {
    vi.restoreAllMocks();
  }
}
it.each([
  ['removed', 'generation'], ['removed', 'empty material'], ['removed', 'oversized material'],
  ['demoted', 'generation'], ['demoted', 'empty material'], ['demoted', 'oversized material'],
  ['admin', 'generation'], ['admin', 'empty material'], ['admin', 'oversized material'],
])('checks company rotation permission once for %s with invalid %s', rotationValidationRefusal);

async function rotationPreparationRefusal(historyFailed: boolean, releaseFailed: boolean) {
  await companyPreparationRefusal(historyFailed, releaseFailed, true);
}
it.each([[false, false], [true, false], [false, true], [true, true]])(
  'preserves company rotation access refusal with history=%s release=%s',
  rotationPreparationRefusal);
async function rotationPermissionOnce(outcome: string) {
  await companyPermissionOnce(outcome, true);
}
it.each(['success', 'retry', 'failed history'])(
  'makes one company rotation permission decision for %s', rotationPermissionOnce);
async function rotationStageRace(kind: string) {
  await companyStageRace(kind, true);
}
it.each(['admin', 'opt-in', 'registration', 'deadline'])(
  'refuses company rotation after %s changes during staging', rotationStageRace);

async function rotationRecovery(kind: string) {
  await useDuplicateExpiryBroker();
  const test = await companyRotationFixture();
  if (kind === 'stage') {
    const stage = test.store.custody.stage.bind(test.store.custody);
    async function loseStageReply(...args: Parameters<typeof stage>): Promise<never> {
      await stage(...args);
      throw new Error(material);
    }
    vi.spyOn(test.store.custody, 'stage').mockImplementationOnce(loseStageReply);
  } else {
    const append = events.store.append.bind(events.store);
    async function loseReply(command: AppendCommand) {
      if (kind !== 'unknown') {
        await append(command);
      }
      return { status: 'unavailable' as const, cause: new Error(material) };
    }
    vi.spyOn(events.store, 'append').mockImplementationOnce(loseReply);
  }
  await expect(test.save()).rejects.toThrow(/^Company connection unavailable$/u);
  vi.restoreAllMocks();
  expect(test.store.creates).toBe(2);
  expect(test.store.deletes).toBe(0);
  expect(test.store.secrets.size).toBe(2);
  if (kind === 'unknown') {
    expect(foldCompanyConnection(await test.rows()).data?.activation.generation).toBe(1);
    return;
  }
  if (kind === 'uid' || kind === 'resourceVersion') {
    test.store.secret.metadata[kind] = 'replacement';
  }
  const changed: Record<string, object> = {
    binding: { appendUntil: test.input.appendUntil + 1 },
    position: { expectedSequence: test.input.expectedSequence + 1 },
    generation: { expectedGeneration: 2 },
  };
  if (kind === 'stage' || kind === 'append') {
    await delay(150);
    const writes = vi.spyOn(events.store, 'append');
    if (kind === 'append') {
      vi.spyOn(Date, 'now').mockReturnValue(test.input.appendUntil + 1);
    }
    const receipt = await test.save();
    expect(receipt.generation).toBe(2);
    expect(await test.save()).toEqual(receipt);
    expect(writes).toHaveBeenCalledTimes(kind === 'stage' ? 1 : 0);
  } else {
    const input = { ...test.input, ...changed[kind] };
    const supplied = kind === 'material' ? 'different' : 'synthetic-replacement';
    await expect(test.save(input, supplied)).rejects.toThrow(/^Company connection unavailable$/u);
  }
  vi.restoreAllMocks();
  expect(await test.rows()).toHaveLength(2);
  expect(test.store.creates).toBe(2);
  expect(test.store.deletes).toBe(0);
}
it.each(['stage', 'append', 'unknown', 'material', 'binding', 'position', 'generation',
  'uid', 'resourceVersion'])('recovers or refuses company rotation after %s', rotationRecovery);

async function refusesRotation(kind: string) {
  const test = await companyRotationFixture();
  let binding = consentBinding;
  let actorId = test.userId;
  const patches: Record<string, object> = { position: { expectedSequence: 1 },
    generation: { expectedGeneration: 2 }, installation: { connectionId: 'another' },
    absent: { serverId: 'absent' } };
  if (kind === 'absent' || kind === 'personal') {
    const mode = kind === 'personal' ? 'personal' : 'company';
    const other = await companyFixture(false, mode);
    patches[kind] = { serverId: other.input.serverId,
      registrationRevision: other.input.registrationRevision };
  }
  if (kind === 'removed') {
    await test.removeAdmin();
  } else if (kind === 'revoked') {
    await test.disable();
  } else if (kind === 'silo') {
    binding = { ...binding, silo: 'foreign' };
  } else if (kind === 'custodian') {
    const other = await companyFixture();
    actorId = other.userId;
  } else if (kind === 'ordinary') {
    const demoted = envelope('test', `member-${test.userId}`, 'member.role_changed', {
      memberId: test.userId, previousRole: 'admin', newRole: 'member', changedBy: 'owner',
    });
    await events.seed([demoted]);
  }
  const input = { ...test.input, ...patches[kind] };
  const pending = test.save(input, 'synthetic-replacement', binding, actorId);
  if (kind === 'ordinary' || kind === 'removed') {
    await expect(pending).rejects.toBeInstanceOf(MemberAccessRefused);
  } else {
    await expect(pending).rejects.toThrow(/^Company connection unavailable$/u);
  }
  expect(test.store.creates).toBe(1);
  expect(await test.rows()).toHaveLength(1);
}
it.each(['position', 'generation', 'installation', 'absent', 'revoked', 'silo',
  'ordinary', 'removed', 'custodian', 'personal'])('refuses company rotation with %s', refusesRotation);

async function rotationReplay(field: string) {
  const test = await companyRotationFixture();
  await test.save();
  const rows = await test.rows();
  const previous = rows[0]!;
  const row = rows[1]!;
  const data = companyConnectionRefreshedDataSchema.parse(row.event.data);
  const activation = data.activation;
  const patches: Record<string, object> = { generation: { generation: 3 },
    position: { expectedSequence: row.sequence }, installation: { connectionId: 'other' },
    registration: { registrationRevision: activation.registrationRevision + 1 },
    optIn: { optInRevision: activation.optInRevision + 1 },
    endpoint: { endpointDigest: 'f'.repeat(64) }, reason: { reason: 'oauth_confirmed' } };
  row.event.data = { ...data, activation: { ...activation, ...patches[field] } };
  if (field === 'custodian') {
    row.event.principal = { kind: 'human', id: 'other-admin' };
    row.event.data = { ...data, custodianId: 'other-admin',
      activation: { ...activation, changedBy: 'other-admin' } };
  } else if (field === 'reference') {
    const old = z.object({ secretRef: z.string() }).parse(previous.event.data);
    row.event.data = { ...data, secretRef: old.secretRef };
  } else if (field === 'order') {
    rows.push(previous, row);
  } else if (field === 'type') {
    row.event.type = 'connection.created';
  } else if (field === 'personal') {
    row.event.data = { ...data, userId: test.userId };
  }
  expect(foldCompanyConnection(rows).status).toBe('unavailable');
  expect(foldConnection(rows).status).toBe('unavailable');
}
it.each(['generation', 'position', 'installation', 'registration', 'optIn', 'endpoint',
  'reason', 'custodian', 'reference', 'order', 'type', 'personal'])(
  'refuses company rotation replay with changed %s', rotationReplay);

async function rotationSchemas() {
  const test = await companyRotationFixture();
  await test.save();
  const rows = await test.rows();
  const row = rows[1]!;
  const data = companyConnectionRefreshedDataSchema.parse(row.event.data);
  expect(parseEventByType(row.event).success).toBe(true);
  expect(connectionRefreshedDataSchema.safeParse(data).success).toBe(false);
  const hybrid = { ...row.event, data: { ...data, userId: test.userId } };
  expect(parseEventByType(hybrid).success).toBe(false);
  const missingCustodian = { ...row.event, data: { ...data, custodianId: undefined } };
  expect(parseEventByType(missingCustodian).success).toBe(false);
  const personal = { userId: test.userId, serverId: data.serverId, profile: data.profile,
    secretRef: data.secretRef, activation: { ...data.activation, ownerKind: 'personal',
      purpose: 'personal' } };
  expect(connectionRefreshedDataSchema.safeParse(personal).success).toBe(false);
  const { registrationRevision: _registration, optInRevision: _optIn, ...activation } =
    personal.activation;
  const valid = { ...personal, activation };
  expect(connectionRefreshedDataSchema.safeParse(valid).success).toBe(true);
  const oauth = { ...valid, activation: { ...activation, reason: 'oauth_confirmed',
    account: { issuer: 'https://issuer.example.test', subject: 'upstream-user',
      scopes: ['openid'], expiresAt: Date.now() + 60_000 } } };
  expect(connectionRefreshedDataSchema.safeParse(oauth).success).toBe(true);
  expect(companyConnectionRefreshedDataSchema.safeParse(oauth).success).toBe(false);
}
it('keeps company rotation separate from strict personal and OAuth schemas', rotationSchemas);

async function companyConsentFixture(enable = true) {
  const test = await companyFixture(enable, 'company', true);
  const { appendUntil: unused, ...input } = test.input;
  void unused;
  const memberRevision = await events.store.head(`member-${test.userId}`);
  const session = { sessionDigest: 'b'.repeat(64), memberRevision };
  const rows = await history(events.store, `mcp-${input.serverId}`, 'test');
  const configuration = oauthFixture(true, input.serverId).configuration;
  configuration.policyRevision = toolPolicyFromRows(rows).policyRevision;
  const loader = { loadConfiguration };
  function loadConfiguration() { return configuration; }
  async function prepare(raw: unknown = input, currentSession: unknown = session,
    custody = test.store.custody, actor = test.userId) {
    return prepareCompanyOAuthAttempt(events.store, consentBinding, actor, currentSession,
      custody, raw, loader.loadConfiguration);
  }
  return { ...test, input, session, configuration, loader, prepare, serverRows: rows };
}
async function preparesCompanyConsent(lostReply: boolean) {
  const test = await companyConsentFixture();
  const before = Date.now();
  const writes = vi.spyOn(events.store, 'append');
  const access = vi.spyOn(memberAuthority, 'activeMember');
  const stage = test.store.custody.prepareAttempt.bind(test.store.custody);
  async function loseReply(...args: Parameters<typeof stage>) {
    await stage(...args);
    return { status: 'unknown' as const };
  }
  try {
    if (lostReply) {
      const fault = vi.spyOn(test.store.custody, 'prepareAttempt').mockImplementationOnce(loseReply);
      expect(await test.prepare()).toEqual({ status: 'unknown' });
      fault.mockRestore();
      access.mockClear();
    }
    const first = await test.prepare();
    expect(first.status).toBe('prepared');
    if (first.status !== 'prepared') throw new Error('Fixture preparation failed');
    expect(first.stage).toMatchObject({ ownerKind: 'company', purpose: 'company',
      siloId: 'test', custodianId: test.userId, registrationRevision: test.input.registrationRevision,
      optInRevision: test.input.optInRevision });
    expect(first.stage).not.toHaveProperty('userId');
    expect(first.stage.appendUntil).toBeGreaterThanOrEqual(before + 600_000);
    expect(first.stage.appendUntil).toBeLessThanOrEqual(Date.now() + 600_000);
    expect(first.requestedScopes).toEqual(['openid', 'read']);
    const contents = await test.store.custody.readAttempt(first.stage, first.identity);
    const secrets = z.object({ state: z.string(), verifier: z.string(), nonce: z.string() })
      .parse(JSON.parse(contents!));
    for (const value of Object.values(secrets)) {
      expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/u);
      expect(JSON.stringify(first)).not.toContain(value);
    }
    const hash = createHash('sha256');
    hash.update(secrets.verifier);
    expect(first.challenge).toBe(hash.digest('base64url'));
    expect(access).toHaveBeenCalledTimes(1);
    expect(await test.prepare(test.input, test.session, test.store.restart())).toEqual(first);
    expect(access).toHaveBeenCalledTimes(2);
    expect(test.store.creates).toBe(1);
    expect(test.store.deletes).toBe(0);
    expect(writes).not.toHaveBeenCalled();
    expect(await test.rows()).toEqual([]);
  } finally { vi.restoreAllMocks(); }
}
it.each([false, true])('prepares one private company OAuth attempt, lost reply: %s',
  preparesCompanyConsent);

async function refusesCompanyConsentChange(field: string) {
  const test = await companyConsentFixture(field !== 'opt-in');
  const needsOriginal = !['opt-in', 'memberRevision', 'policy', 'registration',
    'optInRevision', 'installation'].includes(field);
  if (needsOriginal) expect((await test.prepare()).status).toBe('prepared');
  const input = { ...test.input };
  const session = { ...test.session };
  if (field === 'session') session.sessionDigest = 'c'.repeat(64);
  else if (field === 'memberRevision') session.memberRevision += 1;
  else if (field === 'profile') input.profileId = 'other';
  else if (field === 'installation') input.connectionId = 'other';
  else if (field === 'registration') input.registrationRevision += 1;
  else if (field === 'optInRevision') input.optInRevision += 1;
  else if (field === 'issuer') test.configuration.issuer = 'https://other.example.test/';
  else if (field === 'callback') test.configuration.redirectUri = 'https://other.example.test/callback';
  else if (field === 'client') test.configuration.clientId = 'other';
  else if (field === 'policy') test.configuration.policyRevision += 1;
  else if (field === 'scopes') test.configuration.toolScopes['data.write'] = ['extra'];
  else if (field === 'unknown') test.store.failReads();
  expect(await test.prepare(input, session)).toEqual({ status: 'unknown' });
  expect(test.store.creates).toBe(needsOriginal ? 1 : 0);
}
it.each(['session', 'memberRevision', 'profile', 'installation', 'registration', 'optInRevision',
  'issuer', 'callback', 'client', 'policy', 'scopes', 'unknown', 'opt-in'])(
  'refuses changed company OAuth %s without another private copy', refusesCompanyConsentChange);

async function refusesCompanyConsentAccess(kind: string, invalid: boolean) {
  const test = await companyConsentFixture();
  const type = kind === 'removed' ? 'member.removed' : 'member.role_changed';
  const data = kind === 'removed'
    ? { memberId: test.userId, removedBy: 'owner' }
    : { memberId: test.userId, previousRole: 'admin', newRole: 'member', changedBy: 'owner' };
  const changed = envelope('test', `member-${test.userId}`, type, data);
  await events.seed([changed]);
  const access = vi.spyOn(memberAuthority, 'activeMember');
  const read = events.store.readStream.bind(events.store);
  async function* failedHistory(subject: string, from?: number, deadline?: number) {
    if (subject === test.subject) throw new Error(material);
    yield* read(subject, from, deadline);
  }
  vi.spyOn(events.store, 'readStream').mockImplementation(failedHistory);
  try {
    await expect(test.prepare(invalid ? { ...test.input, userId: 'test' } : test.input))
      .rejects.toBeInstanceOf(MemberAccessRefused);
    expect(access).toHaveBeenCalledTimes(1);
    expect(test.store.creates).toBe(0);
  } finally { vi.restoreAllMocks(); }
}
it.each([['removed', false], ['removed', true], ['demoted', false], ['demoted', true]] as const)(
  'preserves company OAuth %s refusal with failed history and invalid input %s',
  refusesCompanyConsentAccess);

async function companyConsentSavedRefusalBeforePositionFailure(kind: string) {
  const test = await companyConsentFixture();
  let changed;
  if (kind === 'removed') {
    changed = envelope('test', `member-${test.userId}`, 'member.removed', {
      memberId: test.userId, removedBy: 'owner',
    });
  } else {
    changed = envelope('test', `member-${test.userId}`, 'member.role_changed', {
      memberId: test.userId, previousRole: 'admin', newRole: 'member', changedBy: 'owner',
    });
  }
  await events.seed([changed]);
  const access = vi.spyOn(memberAuthority, 'activeMember');
  const custody = vi.spyOn(test.store.custody, 'prepareAttempt');
  const reads = vi.spyOn(events.store, 'readStream');
  vi.spyOn(events.store, 'head').mockRejectedValue(new Error('Position read unavailable'));
  try {
    await expect(test.prepare()).rejects.toBeInstanceOf(MemberAccessRefused);
    expect(access).toHaveBeenCalledTimes(1);
    let memberReads = 0;
    for (const [subject] of reads.mock.calls) {
      if (subject === `member-${test.userId}`) {
        memberReads += 1;
      }
    }
    expect(memberReads).toBe(1);
    expect(custody).not.toHaveBeenCalled();
    expect(test.store.creates).toBe(0);
  } finally {
    vi.restoreAllMocks();
  }
}
it.each(['removed', 'demoted'])(
  'preserves company OAuth %s refusal before a failing position read',
  companyConsentSavedRefusalBeforePositionFailure);

async function companyConsentCatalogueRenewal() {
  const test = await companyConsentFixture();
  const stage = test.store.custody.prepareAttempt.bind(test.store.custody);
  const policy = toolPolicyFromRows(test.serverRows);
  async function renewedStage(...args: Parameters<typeof stage>) {
    const prepared = await stage(...args);
    const checkedAt = Date.now();
    const renewed = envelope('test', `mcp-${test.input.serverId}`, 'mcp.catalogue_checked', {
      serverId: test.input.serverId, outcome: 'unchanged',
      schemaDigest: policy.catalogue!.schemaDigest,
      checkedAt: new Date(checkedAt).toISOString(),
      expiresAt: new Date(checkedAt + 300_000).toISOString(),
    });
    await events.seed([renewed]);
    return prepared;
  }
  const access = vi.spyOn(memberAuthority, 'activeMember');
  vi.spyOn(test.store.custody, 'prepareAttempt').mockImplementationOnce(renewedStage);
  try {
    const prepared = await test.prepare();
    expect(prepared.status).toBe('prepared');
    expect(access).toHaveBeenCalledTimes(1);
    expect(test.store.creates).toBe(1);
    expect(await test.rows()).toEqual([]);
  } finally {
    vi.restoreAllMocks();
  }
}
it('prepares company OAuth when an unchanged catalogue is renewed during staging',
  companyConsentCatalogueRenewal);

async function companyConsentStageRace(kind: string) {
  const test = await companyConsentFixture();
  const stage = test.store.custody.prepareAttempt.bind(test.store.custody);
  async function changedStage(...args: Parameters<typeof stage>) {
    const prepared = await stage(...args);
    if (kind === 'admin') await test.removeAdmin();
    else if (kind === 'opt-in') await test.disable();
    else if (kind === 'configuration') test.configuration.clientId = 'changed';
    else if (kind === 'profile') await test.save();
    else {
      const event = envelope('test', `mcp-${test.input.serverId}`, 'mcp.server_withdrawn',
        { serverId: test.input.serverId, withdrawnBy: test.userId });
      await events.seed([event]);
    }
    return prepared;
  }
  const fault = vi.spyOn(test.store.custody, 'prepareAttempt').mockImplementation(changedStage);
  const access = vi.spyOn(memberAuthority, 'activeMember');
  try {
    expect(await test.prepare()).toEqual({ status: 'unknown' });
    if (kind !== 'opt-in' && kind !== 'profile') expect(access).toHaveBeenCalledTimes(1);
  } finally { fault.mockRestore(); access.mockRestore(); }
}
it.each(['admin', 'opt-in', 'configuration', 'profile', 'policy'])(
  'refuses company OAuth after %s changes during staging', companyConsentStageRace);

async function companyConsentExpiry(boundary: string) {
  const test = await companyConsentFixture();
  const first = await test.prepare();
  if (first.status !== 'prepared') throw new Error('Fixture preparation failed');
  const appendUntil = first.stage.appendUntil;
  // Keep the catalogue live so only the attempt's immutable expiry decides this case.
  const checkedAt = appendUntil - 1000;
  const renewed = envelope('test', `mcp-${test.input.serverId}`, 'mcp.catalogue_checked', {
    serverId: test.input.serverId, outcome: 'unchanged',
    schemaDigest: toolPolicyFromRows(test.serverRows).catalogue!.schemaDigest,
    checkedAt: new Date(checkedAt).toISOString(),
    expiresAt: new Date(checkedAt + 300_000).toISOString(),
  });
  await events.seed([renewed]);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(appendUntil - 1);
  const restarted = test.store.restart();
  const read = restarted.readAttempt.bind(restarted);
  async function delayedRead(...args: Parameters<typeof read>) {
    const contents = await read(...args);
    expect(contents).toBeDefined();
    clock.mockReturnValue(appendUntil);
    return contents;
  }
  if (boundary === 'at') clock.mockReturnValue(appendUntil);
  if (boundary === 'private read') vi.spyOn(restarted, 'readAttempt').mockImplementation(delayedRead);
  const head = events.store.head.bind(events.store);
  let finalRead = false;
  async function delayedHead(...args: Parameters<typeof head>) {
    const position = await head(...args);
    if (args[0] === `connection-company-${test.input.serverId}`) finalRead = true;
    if (args[0] === undefined && finalRead) clock.mockReturnValue(appendUntil);
    return position;
  }
  if (boundary === 'final read') vi.spyOn(events.store, 'head').mockImplementation(delayedHead);
  try {
    const result = await test.prepare(test.input, test.session, restarted);
    expect(result).toEqual(boundary === 'before' ? first : { status: 'unknown' });
    expect(test.store.creates).toBe(1);
  } finally { vi.restoreAllMocks(); }
}
it.each(['before', 'at', 'private read', 'final read'])(
  'keeps company OAuth expiry fixed at the %s boundary', companyConsentExpiry);

async function isolatesCompanyConsent() {
  const test = await companyConsentFixture();
  const first = await test.prepare();
  if (first.status !== 'prepared') throw new Error('Fixture preparation failed');
  for (const patch of [{ siloId: 'foreign' }, { custodianId: 'other' },
    { profileId: 'other' }, { connectionId: 'other' }, { userId: 'test' },
    { purpose: 'personal' }, { purpose: 'validation' }]) {
    const changed = { ...first.stage };
    Object.assign(changed, patch);
    expect(await test.store.custody.readAttempt(changed, first.identity)).toBeUndefined();
  }
  const personal = oauthFixture(true, test.input.serverId);
  const context = { ...personal.context, siloId: 'test', userId: 'company',
    profileId: test.input.profileId, changeRef: test.input.changeRef };
  for (const row of personal.rows) row.event.silo = 'test';
  const own = await prepareOAuthAttempt(test.store.custody, context,
    personal.configuration, personal.rows);
  expect(own.status).toBe('prepared');
  if (own.status !== 'prepared') throw new Error('Fixture preparation failed');
  expect(own.identity.reference).not.toBe(first.identity.reference);
  expect(own.stage.operationId).not.toBe(first.stage.operationId);
  expect(own.challenge).not.toBe(first.challenge);
  expect(await test.store.custody.readAttempt(first.stage, own.identity)).toBeUndefined();
  expect(await test.prepare()).toEqual(first);
}
it('isolates company OAuth custody from other owners, purposes and personal attempts',
  isolatesCompanyConsent);

async function companyConsentOtherActor(role: 'admin' | 'member') {
  const test = await companyConsentFixture();
  const first = await test.prepare();
  const actor = `${test.userId}-other`;
  const joined = envelope('test', `member-${actor}`, 'member.joined', {
    memberId: actor, role, email: `${actor}@example.test`, displayName: actor,
  });
  await events.seed([joined]);
  await memberAuthorisation(consentBinding).handler.handle(joined, pgDb(storage.queue));
  const session = { ...test.session, memberRevision: await events.store.head(`member-${actor}`) };
  const access = vi.spyOn(memberAuthority, 'activeMember');
  try {
    const attempt = test.prepare(test.input, session, test.store.restart(), actor);
    if (role === 'admin') expect(await attempt).toEqual({ status: 'unknown' });
    else await expect(attempt).rejects.toBeInstanceOf(MemberAccessRefused);
    expect(access).toHaveBeenCalledTimes(1);
    expect(test.store.creates).toBe(1);
    expect(await test.prepare()).toEqual(first);
  } finally { access.mockRestore(); }
}
it.each(['admin', 'member'] as const)(
  'refuses company OAuth recovery by another %s', companyConsentOtherActor);

async function companyConsentUnprovedCreate() {
  const test = await companyConsentFixture();
  test.store.loseCreate();
  expect(await test.prepare()).toEqual({ status: 'unknown' });
  expect(await test.prepare(test.input, test.session, test.store.restart()))
    .toEqual({ status: 'unknown' });
  expect(test.store.creates).toBe(1);
}
it('keeps company OAuth unknown when a lost create reply never pinned its identity',
  companyConsentUnprovedCreate);

async function companyConsentFinalWait(kind: string) {
  const test = await companyConsentFixture();
  const head = events.store.head.bind(events.store);
  const clock = vi.spyOn(performance, 'now');
  let finalRead = false;
  let changed = false;
  async function wait(...args: Parameters<typeof head>) {
    const position = await head(...args);
    if (args[0] === `connection-company-${test.input.serverId}`) finalRead = true;
    if (args[0] === undefined && finalRead && !changed) {
      changed = true;
      if (kind === 'deadline') {
        clock.mockReturnValue(args[1]! + 1);
        return position;
      }
      if (kind === 'admin') await test.removeAdmin();
      else {
        const activity = envelope('test', 'member-unrelated', 'member.invited', {
          memberId: 'unrelated', invitationId: 'invitation',
          email: 'unrelated@example.test', role: 'member', invitedBy: test.userId,
        });
        await events.seed([activity]);
      }
      return head(...args);
    }
    return position;
  }
  const fault = vi.spyOn(events.store, 'head').mockImplementation(wait);
  try {
    const result = await test.prepare();
    expect(changed).toBe(true);
    expect(result.status).toBe(kind === 'activity' ? 'prepared' : 'unknown');
  } finally { fault.mockRestore(); clock.mockRestore(); }
}
it.each(['deadline', 'admin', 'activity'])(
  'rechecks company OAuth after final position wait: %s', companyConsentFinalWait);

async function readExactBearerGeneration() {
  const test = await fixture();
  const staged = await test.custody.stage(stage, material);
  expect(staged.identity).toBeDefined();
  expect(await test.custody.readAccessMaterial(stage, staged.identity!, 'bearer')).toBe(material);
  const foreign = { ...stage, userId: 'different-member' };
  expect(await test.custody.readAccessMaterial(foreign, staged.identity!, 'bearer')).toBeUndefined();
  const changed = { ...staged.identity!, resourceVersion: 'different-version' };
  expect(await test.custody.readAccessMaterial(stage, changed, 'bearer')).toBeUndefined();
  expect(await test.custody.readAccessMaterial(stage, staged.identity!)).toBeUndefined();
}
it('reads a bearer only from its exact saved custody generation', readExactBearerGeneration);

async function refuseMalformedStoredBearer(_name: string, value: string) {
  const test = await fixture();
  const staged = await test.custody.stage(stage, value);
  expect(staged.identity).toBeDefined();
  expect(await test.custody.readAccessMaterial(stage, staged.identity!, 'bearer')).toBeUndefined();
}
it.each([['spaces', 'has a space'], ['line break', 'line\nbreak'],
  ['tab', 'tab\tcharacter'], ['non-ASCII', 'non-ascii-£'], ['too long', 'a'.repeat(4097)]])(
  'refuses malformed stored bearer material: %s', refuseMalformedStoredBearer);
