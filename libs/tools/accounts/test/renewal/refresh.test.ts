/** @file Exercise the renewal of a saved OAuth account through claim, exchange, save and recovery. */
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeAll, afterAll, vi, expect, it } from 'vitest';
import { z } from 'zod';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  ConsentEvent,
  ConsentChange,
  changeConsentAccess,
} from '../../../../../tests/fixtures/credentials/src/consent.ts';
import { closeServers } from '../../../../../tests/fixtures/credentials/src/custody.ts';
import { ProviderMode } from '../../../../../tests/fixtures/credentials/src/provider.ts';
import {
  startReconciliation,
  stopReconciliation,
  useDuplicateExpiryBroker,
  events,
  waitForDuplicateExpiry,
} from '../../../../../tests/fixtures/credentials/src/runtime.ts';
import { refreshFixture, claimRefresh, sendRefresh, saveRefresh } from './steps.ts';

/** Pin the public renewal replies independently of the implementation. */
const Receipt = {
  Unknown: 'unknown',
  Saved: 'saved',
  Early: 'not_due',
  Unavailable: 'unavailable',
  Claimed: 'claimed',
  Verified: 'verified',
} as const;

/** Name the independent event values expected from a renewal. */
const Recorded = {
  Member: 'member',
  Human: 'human',
  RefreshStarted: 'connection.refresh_started',
  Created: 'connection.created',
  Bearer: 'bearer_create',
  Confirmed: 'oauth_confirmed',
  Refresh: 'refresh',
} as const;

/** Set the initial account state or change the attempted renewal. */
const Attempt = {
  Missing: 'missing-material',
  Early: 'not-due',
  Generation: 'generation',
  Sequence: 'sequence',
  OtherMember: 'foreign-member',
  OtherSilo: 'foreign-silo',
  OtherProfile: 'foreign-profile',
  Installation: 'installation',
  Identity: 'uid',
  Version: 'version',
  Verifier: 'verifier',
  NoStart: 'no-start',
  Owner: 'owner',
  Silo: 'silo',
  Bearer: 'bearer',
  Legacy: 'legacy',
} as const;

/** Select the step at which the test changes access or interrupts the worker. */
const Wait = {
  Publication: 'publication',
  PrivateRead: 'private-read',
  FinalRead: 'final-read',
  Dns: 'dns',
  Reply: 'reply',
  ResultRead: 'result-read',
  Marker: 'marker',
  Append: 'append',
  Delete: 'delete',
  Stage: 'stage',
} as const;

/** Choose a retry, competing claim or delay at the selected step. */
const Interruption = {
  LostReply: 'lost-reply',
  Unrelated: 'unrelated',
  Deadline: 'deadline',
  Slow: 'slow',
  Throw: 'throw',
  Race: 'race',
  Expiry: 'expiry',
} as const;

const purposeSchema = z.object({ purpose: z.string() });

afterEach(closeServers);

beforeAll(startReconciliation, 120_000);

afterAll(stopReconciliation);

async function refreshRaceAndRecovery(mode: string)
{
  await useDuplicateExpiryBroker();
  const test = await refreshFixture();
  try {
    const append = events.store.append.bind(events.store);
    async function loseReply(command: AppendCommand): Promise<never>
    {
      await append(command);
      throw new Error('refresh-canary');
    }
    if (mode === Interruption.LostReply) {
      const eventsStoreAppendSpy = vi.spyOn(events.store, 'append');
      eventsStoreAppendSpy.mockImplementationOnce(loseReply);
      const startCheck = expect(await test.start());
      startCheck.toEqual({ status: Receipt.Unknown });
    }
    const competing = { ...test.input, changeRef: 'refresh-second' };
    const results = await Promise.all([test.start(), test.start(competing)]);
    const firstReceiptCheck = expect(results[0]);
    firstReceiptCheck.toEqual(results[1]);
    const savedReceiptCheck = expect(results[0]);
    savedReceiptCheck.toMatchObject({ status: Receipt.Saved, generation: 1, callsAvailable: false });
    const rows = await history(events.store, test.subject, 'test');
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(4);
    const refreshStartCheck = expect(rows[3]!.event.type);
    refreshStartCheck.toBe(Recorded.RefreshStarted);
    const probe = envelope('test', `member-probe-${test.session.userId}`, ConsentEvent.Joined, {
      memberId: 'probe', email: 'probe@example.test', displayName: 'Probe', role: Recorded.Member,
    }, rows[3]!.event.id);
    await waitForDuplicateExpiry(probe, rows[3]!.sequence);
    const effects = vi.spyOn(globalThis, 'fetch');
    const rebuilt = foldConnection(structuredClone(rows));
    const rebuiltDataCheck = expect(rebuilt.data);
    rebuiltDataCheck.toEqual(test.generation);
    const rebuiltLastGenerationCheck = expect(rebuilt.lastGeneration);
    rebuiltLastGenerationCheck.toBe(1);
    const rebuiltStatusCheck = expect(rebuilt.status);
    rebuiltStatusCheck.toBe(Receipt.Unavailable);
    const attemptSequenceCheck = expect(rebuilt.refreshAttempt?.sequence);
    attemptSequenceCheck.toBe(rows[3]!.sequence);
    const effectsCheck = expect(effects);
    effectsCheck.not.toHaveBeenCalled();
    const writes = vi.spyOn(events.store, 'append');
    writes.mockClear();
    const startCheck = expect(await test.start(test.input, test.session, true));
    startCheck.toEqual(results[0]);
    const competingStartCheck = expect(await test.start(competing, test.session, true));
    competingStartCheck.toEqual(results[0]);
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toEqual(rows);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
    const storeCreatesCheck = expect(test.store.creates);
    storeCreatesCheck.toBe(4);
    const safeOutputCheck = expect(JSON.stringify({ rows, results }));
    safeOutputCheck.not.toMatch(/result-canary|refresh-canary/);
  } finally {
    await test.close();
  }
}

it.each([Interruption.Race, Interruption.LostReply])(
  'starts one OAuth refresh after %s and recovers both references beyond deduplication',
  refreshRaceAndRecovery);

async function refusesRefresh(change: string)
{
  const mode = change === Attempt.Missing ? ProviderMode.MissingRefresh : ProviderMode.Valid;
  const test = await refreshFixture(mode);
  try {
    const input = { ...test.input };
    const session = { ...test.session };
    if (change === Attempt.Early) {
      const dateNowSpy = vi.spyOn(Date, 'now');
      dateNowSpy.mockReturnValue(test.dueAt - 60_000);
    } else if (change === Attempt.Generation) {
      input.expectedGeneration = 2;
    } else if (change === Attempt.Sequence) {
      input.expectedSequence++;
    } else if (change === Attempt.OtherMember) {
      session.userId = 'another-member';
    } else if (change === Attempt.OtherSilo) {
      session.siloId = 'another-silo';
    } else if (change === Attempt.OtherProfile) {
      input.profileId = 'another-profile';
    } else if (change === Attempt.Installation) {
      input.connectionId = 'another-installation';
    } else if (change === Attempt.Identity) {
      test.store.secret.metadata.uid = 'replaced';
    } else if (change === Attempt.Version) {
      test.store.secret.metadata.resourceVersion = '2';
    } else if (change === Attempt.Verifier) {
      test.configuration.identityVerification!.publicKey += '\n';
    } else {
      await changeConsentAccess(test, change);
    }
    const result = await test.start(input, session);
    const status = change === Attempt.Early ? Receipt.Early : Receipt.Unknown;
    const resultCheck = expect(result);
    resultCheck.toEqual({ status });
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(3);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it.each([Attempt.Early, Attempt.Missing, Attempt.Generation, Attempt.Sequence, Attempt.OtherMember,
  Attempt.OtherSilo, Attempt.OtherProfile, Attempt.Installation, Attempt.Identity, Attempt.Version,
  ConsentChange.Configuration,
  ConsentChange.Policy, ConsentChange.Disable, 'removed', Attempt.Verifier])(
  'refuses OAuth refresh with %s', refusesRefresh);

async function refusesRefreshDuringWait(point: string, change: string)
{
  const test = await refreshFixture();
  try {
    async function changeAccess()
    {
      if (change === Interruption.Unrelated) {
        const event = envelope('test', 'member-unrelated-refresh', ConsentEvent.Joined, {
          memberId: 'unrelated', email: 'other@example.test', displayName: 'Other',
          role: Recorded.Member,
        });
        await events.seed([event]);
      } else if (change === Interruption.Deadline) {
        const performanceNowSpy = vi.spyOn(performance, 'now');
        performanceNowSpy.mockReturnValue(performance.now() + 2001);
      } else {
        await changeConsentAccess(test, change);
      }
    }
    if (point === Wait.Publication) {
      const append = events.store.append.bind(events.store);
      async function beforeAppend(command: AppendCommand)
      {
        fault.mockRestore();
        await changeAccess();
        return append(command);
      }
      const fault = vi.spyOn(events.store, 'append');
      fault.mockImplementationOnce(beforeAppend);
    } else {
      const check = test.custody.hasRefreshMaterial.bind(test.custody);
      async function afterPreparation(...args: Parameters<typeof check>)
      {
        const result = await check(...args);
        await changeAccess();
        return result;
      }
      const availabilitySpy = vi.spyOn(test.custody, 'hasRefreshMaterial');
      availabilitySpy.mockImplementationOnce(afterPreparation);
    }
    const result = await test.start();
    const succeeds = change === Interruption.Unrelated;
    const resultStatusCheck = expect(result.status);
    resultStatusCheck.toBe(succeeds ? Receipt.Saved : Receipt.Unknown);
    const rows = await history(events.store, test.subject, 'test');
    function isAttempt(row: StoredEvent)
    {
      return row.event.type === Recorded.RefreshStarted;
    }
    const attemptsCheck = expect(rows.filter(isAttempt));
    attemptsCheck.toHaveLength(succeeds ? 1 : 0);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

const refreshWaitCases: [string, string][] = [];

for (const point of ['preparation', Wait.Publication]) {
  for (const change of [
    'removed', ConsentChange.Policy, ConsentChange.Profile, ConsentChange.Configuration,
    ConsentChange.Disable, Interruption.Unrelated,
  ]) {
    refreshWaitCases.push([point, change]);
  }
}

refreshWaitCases.push([Wait.Publication, Interruption.Deadline]);

it.each(refreshWaitCases)(
  'checks OAuth refresh after %s changes %s', refusesRefreshDuringWait);

async function checksRefreshReceiptBindings()
{
  const test = await refreshFixture();
  try {
    const receipt = await test.start();
    const receiptStatusCheck = expect(receipt.status);
    receiptStatusCheck.toBe(Receipt.Saved);
    for (const patch of [{ expectedGeneration: 2 }, { expectedSequence: 1 },
      { connectionId: 'other' }, { profileId: 'other' }, { serverId: 'other' }]) {
      const changedStartCheck = expect(await test.start({ ...test.input, ...patch }));
      changedStartCheck.toEqual({ status: Receipt.Unknown });
    }
    test.configuration.clientId = 'changed';
    const startCheck = expect(await test.start());
    startCheck.toEqual({ status: Receipt.Unknown });
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(4);
  } finally {
    await test.close();
  }
}

it('refuses changed bindings under a saved OAuth refresh reference', checksRefreshReceiptBindings);

async function checksRefreshHistory(mode: string)
{
  const test = await refreshFixture();
  try {
    const read = events.store.readStream.bind(events.store);
    let delayed = false;
    async function* changedHistory(...args: Parameters<typeof read>)
    {
      for await (const row of read(...args)) {
        const subjectCheck = expect(args[0]);
        subjectCheck.not.toMatch(/^conversation-/u);
        if (mode === Attempt.Bearer && args[0] === test.subject &&
            row.event.type !== Recorded.Created) {
          continue;
        }
        if (args[0] === test.subject && row.event.type === Recorded.Created) {
          if (mode === Interruption.Slow) {
            const readBudgetCheck = expect(args[2]! - performance.now());
            readBudgetCheck.toBeGreaterThan(2000);
            await delay(2100);
            delayed = true;
          } else {
            const altered = structuredClone(row);
            const schema = z.object({ activation: savedEventFields });
            const payload = schema.parse(altered.event.data);
            delete payload.activation['configurationDigest'];
            if (mode === Attempt.Bearer) {
              payload.activation['reason'] = Recorded.Bearer;
              payload.activation['expectedSequence'] = 0;
              delete payload.activation['account'];
            }
            altered.event.data = { ...test.generation, activation: payload.activation };
            if (mode === Attempt.Bearer) {
              const changedHistoryCheck = expect(foldConnection([altered]).status);
              changedHistoryCheck.toBe('saved_unverified');
            }
            if (mode === Attempt.Legacy) {
              const legacy = { userId: test.generation.userId, serverId: test.generation.serverId,
                profile: test.generation.profile, secretRef: test.generation.secretRef };
              altered.event.data = legacy;
            }
            yield altered;
            continue;
          }
        }
        yield row;
      }
    }
    const eventsStoreReadStreamSpy = vi.spyOn(events.store, 'readStream');
    eventsStoreReadStreamSpy.mockImplementation(changedHistory);
    const result = await test.start();
    const resultStatusCheck = expect(result.status);
    resultStatusCheck.toBe(mode === Interruption.Slow ? Receipt.Saved : Receipt.Unknown);
    const delayedCheck = expect(delayed);
    delayedCheck.toBe(mode === Interruption.Slow);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it.each([Interruption.Slow, Attempt.Legacy, Attempt.Bearer, 'old-oauth'])(
  'checks OAuth refresh with %s profile history before its short access check', checksRefreshHistory);

async function claimsRefreshOnce(mode: string)
{
  await useDuplicateExpiryBroker();
  const test = await refreshFixture();
  try {
    const start = await test.start();
    const { takePersonalOAuthRefreshClaim } = await import('../../src/oauth/oauth-refresh.ts');
    const startReceiptCheck = expect(takePersonalOAuthRefreshClaim(start));
    startReceiptCheck.toBeUndefined();
    const append = events.store.append.bind(events.store);
    async function loseReply(command: AppendCommand)
    {
      await append(command);
      if (mode === Interruption.Throw) {
        throw new Error('refresh-canary', { cause: new Error(test.responseText) });
      }
      return { status: Receipt.Unavailable, cause: new Error(test.responseText) };
    }
    if (mode !== Interruption.Race) {
      const eventsStoreAppendSpy = vi.spyOn(events.store, 'append');
      eventsStoreAppendSpy.mockImplementationOnce(loseReply);
    }
    const competing = { ...test.input, changeRef: 'another-refresh' };
    const results = await Promise.all([claimRefresh(test), claimRefresh(test, competing)]);
    const rows = await history(events.store, test.subject, 'test');
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(5);
    const claimed = rows[4]!;
    const claimedEventTypeCheck = expect(claimed.event.type);
    claimedEventTypeCheck.toBe(ConsentEvent.Claimed);
    const claimedEventDataCheck = expect(claimed.event.data);
    claimedEventDataCheck.toMatchObject({ purpose: Recorded.Refresh,
      secretRef: test.generation.secretRef, uid: test.generation.activation.uid,
      resourceVersion: test.generation.activation.resourceVersion,
      expectedSequence: rows[3]!.sequence });
    function wasClaimed(result: (typeof results)[number])
    {
      return result.status === Receipt.Claimed;
    }
    const live = results.find(wasClaimed);
    const liveClaimCheck = expect(Boolean(live));
    liveClaimCheck.toBe(mode !== Interruption.Throw);
    const copyReceiptCheck = expect(takePersonalOAuthRefreshClaim({ ...live }));
    copyReceiptCheck.toBeUndefined();
    if (live) {
      const consentReuseCheck = expect(await test.run(false, live));
      consentReuseCheck.toEqual({ status: Receipt.Unknown });
      const frozenClaimCheck = expect(Object.isFrozen(live));
      frozenClaimCheck.toBe(true);
      const liveReceiptCheck = expect(takePersonalOAuthRefreshClaim(live));
      liveReceiptCheck.toEqual(live);
      const consumedReceiptCheck = expect(takePersonalOAuthRefreshClaim(live));
      consumedReceiptCheck.toBeUndefined();
    }
    const effects = vi.spyOn(globalThis, 'fetch');
    const rebuilt = foldConnection(structuredClone(rows));
    const rebuiltDataCheck = expect(rebuilt.data);
    rebuiltDataCheck.toEqual(test.generation);
    const rebuiltRefreshAttemptCheck = expect(rebuilt.refreshAttempt);
    rebuiltRefreshAttemptCheck.toEqual(rows[3]);
    const rebuiltRefreshClaimCheck = expect(rebuilt.refreshClaim);
    rebuiltRefreshClaimCheck.toEqual(claimed);
    const rebuiltStatusCheck = expect(rebuilt.status);
    rebuiltStatusCheck.toBe(Receipt.Unavailable);
    const effectsCheck = expect(effects);
    effectsCheck.not.toHaveBeenCalled();
    const probe = envelope('test', `member-claim-probe-${test.session.userId}`, ConsentEvent.Joined, {
      memberId: 'probe', email: 'probe@example.test', displayName: 'Probe', role: Recorded.Member,
    }, claimed.event.id);
    await waitForDuplicateExpiry(probe, claimed.sequence);
    const writes = vi.spyOn(events.store, 'append');
    writes.mockClear();
    const claimCheck = expect(await claimRefresh(test, test.input, test.session, true));
    claimCheck.toEqual({ status: Receipt.Unknown });
    const startCheck = expect(await test.start());
    startCheck.toEqual(start);
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toEqual(rows);
    const storeCreatesCheck = expect(test.store.creates);
    storeCreatesCheck.toBe(4);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
    const publicValues = JSON.stringify({ results, rows });
    for (const canary of ['result-canary', 'refresh-canary', test.responseText]) {
      const digest = createHash('sha256');
      digest.update(canary);
      const publicValuesCheck = expect(publicValues);
      publicValuesCheck.not.toContain(canary);
      const digestCheck = expect(publicValues);
      digestCheck.not.toContain(digest.digest('hex'));
    }
  } finally {
    await test.close();
  }
}

it.each([Interruption.Race, Interruption.LostReply, Interruption.Throw])(
  'claims one refresh after %s without giving restart or copies permission', claimsRefreshOnce);

async function refusesRefreshClaim(change: string)
{
  const test = await refreshFixture();
  try {
    if (change !== Attempt.NoStart) {
      const startCheck = expect((await test.start()).status);
      startCheck.toBe(Receipt.Saved);
    }
    const input = { ...test.input };
    const session = { ...test.session };
    if (change === Attempt.Generation) {
      input.expectedGeneration++;
    } else if (change === Attempt.Sequence) {
      input.expectedSequence++;
    } else if (change === Attempt.Owner) {
      session.userId = 'other';
    } else if (change === Attempt.Silo) {
      session.siloId = 'other';
    } else if (change === ConsentChange.Profile) {
      input.profileId = 'other';
    } else if (change === Attempt.Identity) {
      test.store.secret.metadata.uid = 'replaced';
    } else if (change === Attempt.Version) {
      test.store.secret.metadata.resourceVersion = '2';
    } else if (change !== Attempt.NoStart) {
      await changeConsentAccess(test, change);
    }
    const writes = vi.spyOn(events.store, 'append');
    const claimCheck = expect(await claimRefresh(test, input, session));
    claimCheck.toEqual({ status: Receipt.Unknown });
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it.each([Attempt.NoStart, Attempt.Generation, Attempt.Sequence, Attempt.Owner, Attempt.Silo,
  ConsentChange.Profile, Attempt.Identity, Attempt.Version,
  ConsentChange.Configuration, ConsentChange.Policy, ConsentChange.Disable, 'removed'])(
  'refuses refresh claim with %s', refusesRefreshClaim);

async function checksRefreshClaimWait(point: string, change: string)
{
  const test = await refreshFixture();
  try {
    const startCheck = expect((await test.start()).status);
    startCheck.toBe(Receipt.Saved);
    async function changeAccess()
    {
      if (change === Interruption.Expiry) {
        const dateNowSpy = vi.spyOn(Date, 'now');
        dateNowSpy.mockReturnValue(test.dueAt + 60_001);
      } else if (change === Interruption.Unrelated) {
        const event = envelope('test', 'member-unrelated-claim', ConsentEvent.Joined, {
          memberId: 'other', email: 'other@example.test', displayName: 'Other', role: Recorded.Member,
        });
        await events.seed([event]);
      } else {
        await changeConsentAccess(test, change);
      }
    }
    if (point === Wait.PrivateRead || point === Wait.FinalRead) {
      const read = test.custody.hasRefreshMaterial.bind(test.custody);
      let reads = 0;
      async function afterRead(...args: Parameters<typeof read>)
      {
        const result = await read(...args);
        reads++;
        if (point === Wait.PrivateRead || reads === 2) {
          await changeAccess();
        }
        return result;
      }
      const availabilitySpy = vi.spyOn(test.custody, 'hasRefreshMaterial');
      availabilitySpy.mockImplementation(afterRead);
    } else {
      const append = events.store.append.bind(events.store);
      async function beforeAppend(command: AppendCommand)
      {
        fault.mockRestore();
        await changeAccess();
        return append(command);
      }
      const fault = vi.spyOn(events.store, 'append');
      fault.mockImplementationOnce(beforeAppend);
    }
    const result = await claimRefresh(test);
    const resultStatusCheck = expect(result.status);
    resultStatusCheck.toBe(change === Interruption.Unrelated ? Receipt.Claimed : Receipt.Unknown);
    const rows = await history(events.store, test.subject, 'test');
    function isRefreshClaim(row: StoredEvent)
    {
      if (row.event.type !== ConsentEvent.Claimed)
        return false;
      const data = purposeSchema.parse(row.event.data);
      return data.purpose === Recorded.Refresh;
    }
    const saved = point === Wait.FinalRead || change === Interruption.Unrelated;
    const claimsCheck = expect(rows.filter(isRefreshClaim));
    claimsCheck.toHaveLength(saved ? 1 : 0);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

const refreshClaimWaitCases: [string, string][] = [];

for (const point of [Wait.PrivateRead, Wait.Publication, Wait.FinalRead]) {
  for (const change of [
    'removed', ConsentChange.Policy, ConsentChange.Disable, ConsentChange.Configuration,
    Interruption.Unrelated,
  ]) {
    refreshClaimWaitCases.push([point, change]);
  }
}

refreshClaimWaitCases.push([Wait.Publication, Interruption.Expiry], [Wait.FinalRead, Interruption.Expiry]);

it.each(refreshClaimWaitCases)(
  'checks refresh claim at %s after %s', checksRefreshClaimWait);

async function refusesBlockedRefreshJoin()
{
  const test = await refreshFixture();
  try {
    const startCheck = expect((await test.start()).status);
    startCheck.toBe(Receipt.Saved);
    await changeConsentAccess(test, ConsentChange.Disable);
    const writes = vi.spyOn(events.store, 'append');
    const blockedStartCheck = expect(await test.start());
    blockedStartCheck.toEqual({ status: Receipt.Unknown });
    const writesCheck = expect(writes);
    writesCheck.not.toHaveBeenCalled();
  } finally {
    await test.close();
  }
}

it('refuses an admin block when joining a saved refresh attempt', refusesBlockedRefreshJoin);

async function checksRefreshClaimReplay()
{
  const test = await refreshFixture();
  try {
    const consentRead = vi.spyOn(test.custody, 'readAttempt');
    consentRead.mockRejectedValue(new Error('expired-private-consent-canary'));
    const startCheck = expect((await test.start()).status);
    startCheck.toBe(Receipt.Saved);
    const claimCheck = expect((await claimRefresh(test)).status);
    claimCheck.toBe(Receipt.Claimed);
    const consentReadCheck = expect(consentRead);
    consentReadCheck.not.toHaveBeenCalled();
    const rows = await history(events.store, test.subject, 'test');
    const patches = [
      { purpose: 'consent' }, { attemptId: 'f'.repeat(64) }, { userId: 'other' },
      { serverId: 'other' }, { connectionId: 'other' }, { profile: 'other' },
      { secretRef: 'secret:other' }, { uid: 'other' }, { resourceVersion: 'other' },
      { expectedSequence: rows[2]!.sequence }, { appendUntil: test.dueAt + 120_000 },
    ];
    for (const patch of patches) {
      const altered = structuredClone(rows);
      const claim = altered[4]!;
      const data = savedEventFields.parse(claim.event.data);
      claim.event.data = { ...data, ...patch };
      const tamperedDataCheck = expect(foldConnection(altered).data);
      tamperedDataCheck.toBeUndefined();
    }
    const envelopes = [
      { silo: 'other' }, { subject: 'connection-other' }, { id: 'other' },
      { commandId: 'other' }, { source: 'other' },
      { principal: { kind: Recorded.Human, id: 'other' } },
    ];
    for (const patch of envelopes) {
      const altered = structuredClone(rows);
      altered[4]!.event = { ...altered[4]!.event, ...patch };
      const tamperedDataCheck = expect(foldConnection(altered).data);
      tamperedDataCheck.toBeUndefined();
    }
    const repeated = [...rows, { ...rows[4]!, sequence: rows[4]!.sequence + 1 }];
    const repeatedDataCheck = expect(foldConnection(repeated).data);
    repeatedDataCheck.toBeUndefined();
    const wrongConsent = structuredClone(rows.slice(0, 3));
    const data = savedEventFields.parse(wrongConsent[1]!.event.data);
    wrongConsent[1]!.event.data = { ...data, purpose: Recorded.Refresh };
    const foreignDataCheck = expect(foldConnection(wrongConsent).data);
    foreignDataCheck.toBeUndefined();
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it('retains refresh claims without rereading consent and refuses altered replay bindings',
  checksRefreshClaimReplay);

async function sendsClaimedRefreshOnce()
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const sendCheck = expect(await sendRefresh(test, { ...claim }));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(0);
    const results = await Promise.all([sendRefresh(test, claim), sendRefresh(test, claim)]);
    const firstReceiptCheck = expect(results[0]);
    firstReceiptCheck.toMatchObject({ status: Receipt.Verified, callsAvailable: false });
    // Allow a recovery caller to reach the lock before the live sender has saved its reply.
    const safeResults = [results[0], { status: Receipt.Unknown }];
    const safeResultsCheck = expect(safeResults);
    safeResultsCheck.toContainEqual(results[1]);
    const sendRecoveryCheck = expect(await sendRefresh(test, undefined, true));
    sendRecoveryCheck.toEqual(results[0]);
    const recoveredSendCount = expect(test.refreshSends);
    recoveredSendCount.toBe(1);
    const sendsCheck = expect(test.sends);
    sendsCheck.toBe(1);
    const rows = await history(events.store, test.subject, 'test');
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(5);
    const accountCheck = expect(foldConnection(rows).lastGeneration);
    accountCheck.toBe(1);
    const publicValues = JSON.stringify({ rows, results });
    for (const canary of ['next-access-canary', 'next-refresh-canary', 'refresh-canary']) {
      const hash = createHash('sha256');
      hash.update(canary);
      const publicValuesCheck = expect(publicValues);
      publicValuesCheck.not.toContain(canary);
      const digestCheck = expect(publicValues);
      digestCheck.not.toContain(hash.digest('hex'));
    }
  } finally {
    await test.close();
  }
}

it('sends a claimed refresh once under racing callers and recovers after restart',
  sendsClaimedRefreshOnce);

async function refusesRefreshReply(mode: string)
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    test.setRefreshMode(mode);
    const sendCheck = expect(await sendRefresh(test, claim));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const sendRecoveryCheck = expect(await sendRefresh(test, undefined, true));
    sendRecoveryCheck.toEqual({ status: Receipt.Unknown });
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
    const rows = await history(events.store, test.subject, 'test');
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(5);
    const accountCheck = expect(foldConnection(rows).data);
    accountCheck.toEqual(test.generation);
  } finally {
    await test.close();
  }
}

it.each(['expired', 'revoked', 'audience', 'account', 'unrotated', 'scopes', 'lifetime', 'lost'])(
  'refuses a claimed refresh reply with %s without resending or replacing the account',
  refusesRefreshReply);

async function recoversLostRefreshResult()
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const stage = test.custody.stage.bind(test.custody);
    async function loseReply(...args: Parameters<typeof stage>): Promise<never>
    {
      await stage(...args);
      throw new Error('next-access-canary', { cause: new Error('next-refresh-canary') });
    }
    const custodyStageSpy = vi.spyOn(test.custody, 'stage');
    custodyStageSpy.mockImplementationOnce(loseReply);
    const sendCheck = expect(await sendRefresh(test, claim));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const sendRecoveryCheck = expect(await sendRefresh(test, undefined, true));
    sendRecoveryCheck.toMatchObject({ status: Receipt.Verified });
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
    const storeCreatesCheck = expect(test.store.creates);
    storeCreatesCheck.toBe(5);
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(5);
  } finally {
    await test.close();
  }
}

it('recovers a claimed refresh result after losing its private save reply',
  recoversLostRefreshResult);

async function checksRefreshSendAccess(point: string, change: string)
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const network = { ...test.providerFixture.network };
    async function changeAccess()
    {
      await changeConsentAccess(test, change);
    }
    if (point === Wait.Dns) {
      const resolve = network.resolve!;
      async function changedDns(host: string)
      {
        const addresses = await resolve(host);
        await changeAccess();
        return addresses;
      }
      network.resolve = changedDns;
    } else if (point === Wait.Reply) {
      test.before(changeAccess);
    } else if (point === Wait.ResultRead) {
      const read = test.custody.readAttempt.bind(test.custody);
      async function changedResult(...args: Parameters<typeof read>)
      {
        const result = await read(...args);
        await changeAccess();
        return result;
      }
      const custodyReadAttemptSpy = vi.spyOn(test.custody, 'readAttempt');
      custodyReadAttemptSpy.mockImplementationOnce(changedResult);
    } else if (point === Wait.Marker) {
      const claimSend = test.custody.claimSend.bind(test.custody);
      async function changedMarker(...args: Parameters<typeof claimSend>)
      {
        const result = await claimSend(...args);
        await changeAccess();
        return result;
      }
      const custodyClaimSendSpy = vi.spyOn(test.custody, 'claimSend');
      custodyClaimSendSpy.mockImplementationOnce(changedMarker);
    } else {
      const read = test.custody.readRefreshMaterial.bind(test.custody);
      async function changedRead(...args: Parameters<typeof read>)
      {
        const result = await read(...args);
        await changeAccess();
        return result;
      }
      const privateReadSpy = vi.spyOn(test.custody, 'readRefreshMaterial');
      privateReadSpy.mockImplementationOnce(changedRead);
    }
    const sendCheck = expect(await sendRefresh(test, claim, false, network));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const sendRecoveryCheck = expect(await sendRefresh(test, undefined, true));
    sendRecoveryCheck.toEqual({ status: Receipt.Unknown });
    const sent = point === Wait.Reply || point === Wait.ResultRead;
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(sent ? 1 : 0);
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(5);
  } finally {
    await test.close();
  }
}

const refreshSendAccessCases: [string, string][] = [];

for (const point of [Wait.PrivateRead, Wait.Marker, Wait.Dns, Wait.Reply, Wait.ResultRead]) {
  for (const change of ['removed', ConsentChange.Policy, ConsentChange.Disable, ConsentChange.Configuration]) {
    refreshSendAccessCases.push([point, change]);
  }
}

it.each(refreshSendAccessCases)(
  'refuses a claimed refresh when %s waits for %s', checksRefreshSendAccess);

async function refusesChangedRefreshCustody(change: string)
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const recovered = change.startsWith('result-');
    if (recovered) {
      const sendCheck = expect((await sendRefresh(test, claim)).status);
      sendCheck.toBe(Receipt.Verified);
    }
    if (change.endsWith(Attempt.Identity)) {
      test.store.secret.metadata.uid = 'replaced';
    } else if (change.endsWith(Attempt.Version)) {
      test.store.secret.metadata.resourceVersion = '2';
    } else {
      const dateNowSpy = vi.spyOn(Date, 'now');
      dateNowSpy.mockReturnValue(test.dueAt + 60_001);
    }
    const sendCheck = expect(await sendRefresh(test, claim));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const sendRecoveryCheck = expect(await sendRefresh(test, undefined, true));
    sendRecoveryCheck.toEqual({ status: Receipt.Unknown });
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(recovered ? 1 : 0);
  } finally {
    await test.close();
  }
}

it.each(['generation-uid', 'generation-version', 'result-uid', 'result-version',
  'claim-expired', 'result-expired'])(
  'refuses a claimed refresh with changed %s', refusesChangedRefreshCustody);

async function savesRefreshOnce(fault: string)
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const append = events.store.append.bind(events.store);
    async function lostReply(command: AppendCommand): Promise<never>
    {
      await append(command);
      throw new Error('next-refresh-canary');
    }
    if (fault === Wait.Append) {
      const eventsStoreAppendSpy = vi.spyOn(events.store, 'append');
      eventsStoreAppendSpy.mockImplementationOnce(lostReply);
    } else if (fault === Wait.Delete) {
      test.store.failDeletes(true);
    } else if (fault === Wait.Stage) {
      const stage = test.custody.stage.bind(test.custody);
      async function lostStage(...args: Parameters<typeof stage>)
      {
        const result = await stage(...args);
        if (args[0].generation === 2) {
          throw new Error('next-refresh-canary');
        }
        return result;
      }
      const custodyStageSpy = vi.spyOn(test.custody, 'stage');
      custodyStageSpy.mockImplementation(lostStage);
    }
    const results = await Promise.all([saveRefresh(test, claim), saveRefresh(test, claim)]);
    test.store.failDeletes(false);
    const saved = await saveRefresh(test, undefined, true);
    const savedCheck = expect(saved);
    savedCheck.toMatchObject({ status: Receipt.Saved, generation: 2, callsAvailable: false });
    const dateNowSpy = vi.spyOn(Date, 'now');
    dateNowSpy.mockReturnValue(test.dueAt + 600_000);
    const saveRecoveryCheck = expect(await saveRefresh(test, undefined, true));
    saveRecoveryCheck.toEqual(saved);
    const rows = await history(events.store, test.subject, 'test');
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(6);
    const refreshedEventCheck = expect(rows[5]!.event.type);
    refreshedEventCheck.toBe('connection.refreshed');
    const rebuilt = foldConnection(structuredClone(rows));
    const rebuiltLastGenerationCheck = expect(rebuilt.lastGeneration);
    rebuiltLastGenerationCheck.toBe(2);
    const rebuiltStatusCheck = expect(rebuilt.status);
    rebuiltStatusCheck.toBe(Receipt.Unavailable);
    const rebuiltDataActivationCheck = expect(rebuilt.data?.activation);
    rebuiltDataActivationCheck.toMatchObject({ reason: Recorded.Confirmed, generation: 2,
      account: { subject: 'account-123', scopes: ['read'] } });
    const alterations = { generation: 4, expectedSequence: 0, operationId: 'another-save',
      configurationDigest: 'f'.repeat(64), appendUntil: 1 };
    for (const [field, value] of Object.entries(alterations)) {
      const altered = structuredClone(rows);
      const data = rebuilt.data!;
      altered[5]!.event.data = { ...data, activation: { ...data.activation, [field]: value } };
      const tamperedDataCheck = expect(foldConnection(altered).data);
      tamperedDataCheck.toBeUndefined();
    }
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
    const storeCreatesCheck = expect(test.store.creates);
    storeCreatesCheck.toBe(7);
    const storedCopyCheck = expect(test.store.secrets.has(test.generation.secretRef.slice(7)));
    storedCopyCheck.toBe(false);
    for (const secret of test.store.secrets.values()) {
      const bytes = Buffer.from(secret.data.token, 'base64');
      const contents = bytes.toString();
      const contentsCheck = expect(contents);
      contentsCheck.not.toContain('"refresh_token":"refresh-canary"');
    }
    const sendCheck = expect(await sendRefresh(test, claim));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const publicValues = JSON.stringify({ rows, results, saved });
    const publicValuesCheck = expect(publicValues);
    publicValuesCheck.not.toMatch(/next-access-canary|next-refresh-canary|refresh-canary/);
  } finally {
    await test.close();
  }
}

it.each(['none', Wait.Append, Wait.Delete, Wait.Stage])(
  'saves the next OAuth generation once and retires old copies after %s failure', savesRefreshOnce);

async function retiresRefreshAfterMemberRemoval()
{
  const test = await refreshFixture();
  try {
    const oldCopies: string[] = [];
    for (const secret of test.store.secrets.values()) {
      const bytes = Buffer.from(secret.data.token, 'base64');
      const contents = bytes.toString();
      if (contents.includes('"refresh_token":"refresh-canary"')) {
        oldCopies.push(secret.metadata.name);
      }
    }
    const oldCopiesCheck = expect(oldCopies);
    oldCopiesCheck.toHaveLength(2);
    await test.start();
    const claim = await claimRefresh(test);
    const append = events.store.append.bind(events.store);
    async function lostReply(command: AppendCommand): Promise<never>
    {
      const result = await append(command);
      const resultStatusCheck = expect(result.status);
      resultStatusCheck.toBe('appended');
      throw new Error('Fixture lost refresh save reply');
    }
    const eventsStoreAppendSpy = vi.spyOn(events.store, 'append');
    eventsStoreAppendSpy.mockImplementationOnce(lostReply);
    const saveCheck = expect(await saveRefresh(test, claim));
    saveCheck.toEqual({ status: Receipt.Unknown });
    const savedRows = await history(events.store, test.subject, 'test');
    const savedRowsCheck = expect(savedRows);
    savedRowsCheck.toHaveLength(6);
    const savedRows5EventTypeCheck = expect(savedRows[5]!.event.type);
    savedRows5EventTypeCheck.toBe('connection.refreshed');
    const accountCheck = expect(foldConnection(savedRows).lastGeneration);
    accountCheck.toBe(2);
    for (const name of oldCopies) {
      const storedCopyCheck = expect(test.store.secrets.has(name));
      storedCopyCheck.toBe(true);
    }
    await changeConsentAccess(test, 'removed');
    const saveRecoveryCheck = expect(await saveRefresh(test, undefined, true));
    saveRecoveryCheck.toEqual({ status: Receipt.Unknown });
    for (const name of oldCopies) {
      const storedCopyCheck = expect(test.store.secrets.has(name));
      storedCopyCheck.toBe(false);
    }
    const storeDeletesCheck = expect(test.store.deletes);
    storeDeletesCheck.toBe(2);
    const repeatedSaveCheck = expect(await saveRefresh(test, undefined, true));
    repeatedSaveCheck.toEqual({ status: Receipt.Unknown });
    const finalDeletionCount = expect(test.store.deletes);
    finalDeletionCount.toBe(2);
    const finalHistoryCheck = expect(await history(events.store, test.subject, 'test'));
    finalHistoryCheck.toEqual(savedRows);
    const storeCreatesCheck = expect(test.store.creates);
    storeCreatesCheck.toBe(7);
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it('retires both old OAuth copies after a lost save reply and member removal',
  retiresRefreshAfterMemberRemoval);

async function refusesNewRefreshAfterMemberRemoval()
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const sendCheck = expect((await sendRefresh(test, claim)).status);
    sendCheck.toBe(Receipt.Verified);
    const originalRows = await history(events.store, test.subject, 'test');
    const originalRowsCheck = expect(originalRows);
    originalRowsCheck.toHaveLength(5);
    await changeConsentAccess(test, 'removed');
    const anotherAttempt = { ...test.input, changeRef: 'removed-member-refresh' };
    const startCheck = expect(await test.start(anotherAttempt));
    startCheck.toEqual({ status: Receipt.Unknown });
    const saveCheck = expect(await saveRefresh(test, claim));
    saveCheck.toEqual({ status: Receipt.Unknown });
    const saveRecoveryCheck = expect(await saveRefresh(test, undefined, true));
    saveRecoveryCheck.toEqual({ status: Receipt.Unknown });
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toEqual(originalRows);
    const storeCreatesCheck = expect(test.store.creates);
    storeCreatesCheck.toBe(5);
    const storeDeletesCheck = expect(test.store.deletes);
    storeDeletesCheck.toBe(0);
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it('refuses a new OAuth refresh start or save after member removal',
  refusesNewRefreshAfterMemberRemoval);

async function refusesRefreshSave(mode: string)
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    test.setRefreshMode(mode);
    const saveCheck = expect(await saveRefresh(test, claim));
    saveCheck.toEqual({ status: Receipt.Unknown });
    const saveRecoveryCheck = expect(await saveRefresh(test, undefined, true));
    saveRecoveryCheck.toEqual({ status: Receipt.Unknown });
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(5);
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
    const storeDeletesCheck = expect(test.store.deletes);
    storeDeletesCheck.toBe(0);
  } finally {
    await test.close();
  }
}

it.each(['expired', 'revoked', 'audience'])(
  'refuses to save an OAuth refresh reply with %s', refusesRefreshSave);

async function refusesRefreshSaveAtPublication(change: string)
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    const append = events.store.append.bind(events.store);
    async function changedAccess(command: AppendCommand)
    {
      fault.mockRestore();
      if (change === Interruption.Expiry) {
        const dateNowSpy = vi.spyOn(Date, 'now');
        dateNowSpy.mockReturnValue(test.dueAt + 2000);
      } else {
        await changeConsentAccess(test, change);
      }
      return append(command);
    }
    if (change === Interruption.Expiry) {
      test.setRefreshMode('short');
    }
    const fault = vi.spyOn(events.store, 'append');
    fault.mockImplementationOnce(changedAccess);
    const saveCheck = expect(await saveRefresh(test, claim));
    saveCheck.toEqual({ status: Receipt.Unknown });
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(5);
    const storeDeletesCheck = expect(test.store.deletes);
    storeDeletesCheck.toBe(0);
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
  } finally {
    await test.close();
  }
}

it.each([
  'removed', ConsentChange.Policy, ConsentChange.Disable, ConsentChange.Configuration,
  Interruption.Expiry,
])(
  'refuses saving the OAuth refresh after %s at publication', refusesRefreshSaveAtPublication);

async function refreshesTheNextGeneration()
{
  const test = await refreshFixture();
  try {
    test.setRefreshMode('renewable');
    await test.start();
    const saveCheck = expect((await saveRefresh(test, await claimRefresh(test))).status);
    saveCheck.toBe(Receipt.Saved);
    const rows = await history(events.store, test.subject, 'test');
    const second = foldConnection(rows).data!;
    if (second.activation.reason !== Recorded.Confirmed) {
      throw new Error('Fixture account missing');
    }
    test.input.expectedGeneration = 2;
    test.input.expectedSequence = rows[5]!.sequence;
    test.input.changeRef = 'refresh-next';
    test.setRefreshMode('next');
    const dateNowSpy = vi.spyOn(Date, 'now');
    dateNowSpy.mockReturnValue(second.activation.account.expiresAt - 30_000);
    const startCheck = expect((await test.start()).status);
    startCheck.toBe(Receipt.Saved);
    const saved = await saveRefresh(test, await claimRefresh(test));
    const savedCheck = expect(saved);
    savedCheck.toMatchObject({ status: Receipt.Saved, generation: 3 });
    const saveRecoveryCheck = expect(await saveRefresh(test, undefined, true));
    saveRecoveryCheck.toEqual(saved);
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(2);
    const storedCopyCheck = expect(test.store.secrets.has(second.secretRef.slice(7)));
    storedCopyCheck.toBe(false);
    const final = await history(events.store, test.subject, 'test');
    const finalCheck = expect(final);
    finalCheck.toHaveLength(9);
    const accountCheck = expect(foldConnection(final).lastGeneration);
    accountCheck.toBe(3);
  } finally {
    await test.close();
  }
}

it('refreshes the next saved OAuth generation and retires its earlier reply',
  refreshesTheNextGeneration);

async function refusesExpiryDuringFinalRefreshCheck()
{
  const test = await refreshFixture();
  try {
    await test.start();
    const claim = await claimRefresh(test);
    test.setRefreshMode('short');
    const read = test.custody.readAttempt.bind(test.custody);
    let resultRead = false;
    async function observedRead(...args: Parameters<typeof read>)
    {
      const result = await read(...args);
      resultRead = true;
      return result;
    }
    const custodyReadAttemptSpy = vi.spyOn(test.custody, 'readAttempt');
    custodyReadAttemptSpy.mockImplementationOnce(observedRead);
    const load = test.loader.loadConfiguration.bind(test.loader);
    function delayedCheck()
    {
      if (resultRead) {
        const dateNowSpy = vi.spyOn(Date, 'now');
        dateNowSpy.mockReturnValue(test.dueAt + 2000);
      }
      return load();
    }
    const loaderLoadConfigurationSpy = vi.spyOn(test.loader, 'loadConfiguration');
    loaderLoadConfigurationSpy.mockImplementation(delayedCheck);
    const sendCheck = expect(await sendRefresh(test, claim));
    sendCheck.toEqual({ status: Receipt.Unknown });
    const sendRecoveryCheck = expect(await sendRefresh(test, undefined, true));
    sendRecoveryCheck.toEqual({ status: Receipt.Unknown });
    const refreshSendsCheck = expect(test.refreshSends);
    refreshSendsCheck.toBe(1);
    const savedRowsCheck = expect(await history(events.store, test.subject, 'test'));
    savedRowsCheck.toHaveLength(5);
  } finally {
    await test.close();
  }
}

it('refuses reply expiry during final access checks while the refresh claim is still valid',
  refusesExpiryDuringFinalRefreshCheck);
