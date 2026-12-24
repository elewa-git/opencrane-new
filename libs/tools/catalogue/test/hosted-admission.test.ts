import type { EventStore } from '@opencrane/event-store/jetstream';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import {
  hostedImageCheckedSchema,
  hostedImageScanClaimedSchema,
} from '@opencrane/events/hosted-image';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import type { AuthenticatedImageEvidence } from '@opencrane/tools-images-contracts/scan';
import type { SubmittedResult } from '../src/hosted/hosted-admission.types.ts';
import { readHostedAdmission, readHostedImageScanAttempt, foldHostedAdmission }
  from '../src/hosted/hosted-image-reader.ts';
import { writeHostedAdmission as rawWriter, claimHostedImageScan }
  from '../src/hosted/image-admission-writer.ts';
import { writeHostedAdmission as exportedWriter } from
  '@opencrane/tools-catalogue/image-admission-writer';

// Pin the independent examples supplied to the writer and read back from the stream.
const RegistrationKind = { Hosted: 'hosted', Remote: 'remote' } as const;
const PrincipalKind = { Human: 'human', System: 'system' } as const;
const SavedStatus = { Appended: 'appended', Conflict: 'conflict' } as const;
const ImageStatus = {
  Checking: 'checking',
  Admitted: 'admitted',
  Rejected: 'rejected',
  Expired: 'expired',
  Unavailable: 'unavailable',
} as const;
const FailedCheck = { Fail: 'fail', Unavailable: 'unavailable' } as const;
type FailedCheck = (typeof FailedCheck)[keyof typeof FailedCheck];
const imageChecked = 'mcp.image_checked';
const missingReceipt = 'missing';

function mockScannerProof() {
  function hasTestProof(value: AuthenticatedImageEvidence | undefined) {
    return typeof value === 'object' && value !== null;
  }
  return { hasAuthenticatedImageEvidence: hasTestProof };
}
vi.mock('@opencrane/tools-images-malware/walk', mockScannerProof);

let nats: Awaited<ReturnType<typeof natsFixture>>;
async function setup() {
  nats = await natsFixture();
}
async function cleanup() {
  vi.restoreAllMocks();
  await nats.close();
}
beforeEach(setup);
afterEach(cleanup);

const now = new Date();
const digest = 'a'.repeat(64);
const dated = { verdict: 'pass', checkedAt: now.toISOString(),
  expiresAt: new Date(now.getTime() + 3_600_000).toISOString(), engineVersion: '1',
  reportDigest: digest };
const scanned = { ...dated, databaseDigest: digest, databaseUpdatedAt: now.toISOString() };
function result(serverId: string) {
  return { serverId, attemptId: 1, imageDigest: digest, platform: 'linux/amd64',
    checks: { signature: dated, licence: dated, vulnerability: scanned, malware: scanned } };
}
async function writeTestAdmission(store: typeof nats.store, silo: string, raw: SubmittedResult,
  at?: Date) {
  const parsed = hostedImageCheckedSchema.safeParse(raw);
  const fallback = hostedImageCheckedSchema.parse(result('fallback'));
  const checked = parsed.success ? parsed.data : fallback;
  const malware = checked.checks.malware;
  const scanEvidence: AuthenticatedImageEvidence = { silo,
    serverId: checked.serverId, attemptId: checked.attemptId,
    imageDigest: checked.imageDigest, platform: checked.platform, malware };
  function evidence() {
    return Promise.resolve({ verdict: 'clean' as const, malware });
  }
  const proof = { scanEvidence, validateEvidence: evidence };
  return rawWriter(store, silo, raw, at, proof);
}

async function refusesUnvalidatedExport() {
  const serverId = await installed();
  const invented = result(serverId);
  // @ts-expect-error Check callers that omit the required private validator.
  const unchecked = await exportedWriter(nats.store, 'test', invented, now);
  expect(unchecked.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
  function invalidEvidence() {
    return Promise.resolve(false);
  }
  const incomplete = { scanEvidence: undefined, validateEvidence: invalidEvidence };
  // @ts-expect-error Check runtime rejection of an incomplete validator result.
  const refused = await exportedWriter(nats.store, 'test', invented, now, incomplete);
  expect(refused.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
}
it('refuses caller-authored malware facts without checked evidence at the package export',
  refusesUnvalidatedExport);

async function refusesIncompleteEvidence() {
  const serverId = await installed();
  const invented = hostedImageCheckedSchema.parse(result(serverId));
  const wrongMalware = { ...invented.checks.malware, reportDigest: 'b'.repeat(64) };
  const scanEvidence: AuthenticatedImageEvidence = { silo: 'test',
    serverId, attemptId: 1, imageDigest: digest, platform: 'linux/amd64',
    malware: invented.checks.malware };
  function mismatchedEvidence() {
    return Promise.resolve({ verdict: 'clean' as const, malware: wrongMalware });
  }
  const proof = { scanEvidence, validateEvidence: mismatchedEvidence };
  const outcome = await exportedWriter(nats.store, 'test', invented, now, proof);
  expect(outcome.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
}
it('refuses validation of a different malware result', refusesIncompleteEvidence);

async function acceptsMatchingEvidence() {
  const serverId = await installed();
  const checked = hostedImageCheckedSchema.parse(result(serverId));
  const scanEvidence: AuthenticatedImageEvidence = { silo: 'test',
    serverId, attemptId: 1, imageDigest: digest, platform: 'linux/amd64',
    malware: checked.checks.malware };
  function matchingEvidence() {
    return Promise.resolve({ verdict: 'clean' as const, malware: checked.checks.malware });
  }
  const proof = { scanEvidence, validateEvidence: matchingEvidence };
  const outcome = await exportedWriter(nats.store, 'test', checked, now, proof);
  expect(outcome.status).toBe('appended');
  expect(await registrations()).toHaveLength(2);
}
it('requires the validated malware result to match the event', acceptsMatchingEvidence);

async function refusesFabricatedMatchingEvidence() {
  const serverId = await installed();
  const invented = hostedImageCheckedSchema.parse(result(serverId));
  function inventedEvidence() {
    return Promise.resolve({ verdict: 'clean' as const, malware: invented.checks.malware });
  }
  const proof = { scanEvidence: undefined, validateEvidence: inventedEvidence };
  const outcome = await exportedWriter(nats.store, 'test', invented, now, proof);
  expect(outcome.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
}
it('refuses a caller-invented matching validator at the package export',
  refusesFabricatedMatchingEvidence);


async function refusesProofFromAnotherAttempt() {
  const serverId = await installed();
  const checked = hostedImageCheckedSchema.parse(result(serverId));
  const binding = { silo: 'test', serverId, attemptId: 1,
    imageDigest: digest, platform: 'linux/amd64' };
  const changes = [{ silo: 'other' }, { serverId: 'other' }, { attemptId: 2 },
    { imageDigest: 'b'.repeat(64) }, { platform: 'linux/arm64' }];
  function matchingEvidence() {
    return Promise.resolve({ verdict: 'clean' as const, malware: checked.checks.malware });
  }
  for (const change of changes) {
    const scanEvidence: AuthenticatedImageEvidence = { ...binding, ...change,
      malware: checked.checks.malware };
    const proof = { scanEvidence, validateEvidence: matchingEvidence };
    const outcome = await exportedWriter(nats.store, 'test', checked, now, proof);
    expect(outcome.status).toBe('conflict');
    expect(await registrations()).toHaveLength(1);
  }
}
it('refuses scanner proof from another silo, server, attempt, image or platform',
  refusesProofFromAnotherAttempt);

const MalwareBoundary = {
  Verdict: 'verdict',
  Expiry: 'expiry',
  DatabaseAge: 'database age',
} as const;
type MalwareBoundary = (typeof MalwareBoundary)[keyof typeof MalwareBoundary];

/** Change just one field or a failure with its matching reason in an otherwise valid receipt. */
function invalidReceipt(kind: MalwareBoundary, original: AuthenticatedImageEvidence['malware'])
{
  if (kind === MalwareBoundary.Verdict)
    return { ...original, verdict: FailedCheck.Fail, reasonCodes: ['infected'] };
  if (kind === MalwareBoundary.Expiry)
    return { ...original, expiresAt: new Date(Date.now() - 1_000).toISOString() };

  const databaseUpdatedAt = new Date(Date.now() - 86_401_000).toISOString();
  return { ...original, databaseUpdatedAt };
}

async function refusesMalwareBoundary(kind: MalwareBoundary) {
  const serverId = await installed();
  const eventTime = new Date(Date.now() - 5_000);
  const payload = hostedImageCheckedSchema.parse(result(serverId));
  const malware = invalidReceipt(kind, payload.checks.malware);
  const edited = { ...payload, checks: { ...payload.checks, malware } };
  const checked = hostedImageCheckedSchema.parse(edited);
  const scanEvidence: AuthenticatedImageEvidence = { silo: 'test',
    serverId, attemptId: 1, imageDigest: digest, platform: 'linux/amd64',
    malware: checked.checks.malware };
  function evidence() {
    return Promise.resolve({ verdict: 'clean' as const, malware: checked.checks.malware });
  }
  const proof = { scanEvidence, validateEvidence: evidence };
  const written = await exportedWriter(nats.store, 'test', checked, eventTime, proof);
  expect(written.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
}
it.each(Object.values(MalwareBoundary))(
  'refuses the %s malware boundary even with a matching validator',
  refusesMalwareBoundary);

async function rechecksOtherDatabaseAgeAfterValidation() {
  const serverId = await installed();
  const eventTime = new Date();
  const base = result(serverId);
  const vulnerability = { ...base.checks.vulnerability,
    databaseUpdatedAt: new Date(eventTime.getTime() - 86_400_000 + 250).toISOString() };
  const candidate = { ...base, checks: { ...base.checks, vulnerability } };
  const checked = hostedImageCheckedSchema.parse(candidate);
  const malware = checked.checks.malware;
  const scanEvidence: AuthenticatedImageEvidence = { silo: 'test', serverId,
    attemptId: 1, imageDigest: digest, platform: 'linux/amd64', malware };
  async function evidence() {
    await delay(500);
    return { verdict: 'clean' as const, malware };
  }
  const proof = { scanEvidence, validateEvidence: evidence };
  const outcome = await exportedWriter(nats.store, 'test', checked, eventTime, proof);
  expect(outcome.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
}
it('rechecks the separate scan database age after malware validation',
  rechecksOtherDatabaseAgeAfterValidation);

async function installed() {
  const serverId = 'hosted-test';
  const data = { serverId, registeredBy: 'alice', kind: RegistrationKind.Hosted,
    locator: `ghcr.io/elewa/test@sha256:${digest}`,
    installation: { attemptId: 1, platform: 'linux/amd64',
      upstream: { host: 'api.github.com', port: 443 } } };
  const event = envelope('test', `mcp-${serverId}`, 'mcp.server_registered', data);
  event.principal = { kind: PrincipalKind.Human, id: 'alice' };
  const outcome = await nats.store.append({ event, expectedSequence: 0 });
  expect(outcome.status).toBe('appended');
  return serverId;
}
async function registrations() {
  return history(nats.store, 'mcp-hosted-test', 'test');
}

async function onlyOneSimultaneousCallerClaimsScan() {
  const serverId = await installed();
  const claim = { serverId, attemptId: 1, imageDigest: digest, platform: 'linux/amd64' };
  let releaseReads!: () => void;
  let releaseAppends!: () => void;
  function captureReadRelease(resolve: () => void) {
    releaseReads = resolve;
  }
  function captureAppendRelease(resolve: () => void) {
    releaseAppends = resolve;
  }
  const bothRead = new Promise<void>(captureReadRelease);
  const bothAppending = new Promise<void>(captureAppendRelease);
  let readCount = 0;
  let appendCount = 0;
  const appendKinds: string[] = [];

  function separateStore(): EventStore {
    async function* readStream(...args: Parameters<EventStore['readStream']>) {
      for await (const row of nats.store.readStream(...args)) {
        yield row;
      }
      readCount += 1;
      if (readCount === 2) releaseReads();
      await bothRead;
    }

    async function append(...args: Parameters<EventStore['append']>) {
      appendCount += 1;
      if (appendCount === 2) releaseAppends();
      await bothAppending;
      const outcome = await nats.store.append(...args);
      appendKinds.push(outcome.outcome?.kind ?? missingReceipt);
      return outcome;
    }

    const overrides: Partial<EventStore> = { readStream, append };
    function get(target: EventStore, property: keyof EventStore)
    {
      if (Object.hasOwn(overrides, property))
        return overrides[property];
      return Reflect.get(target, property, target);
    }

    return new Proxy(nats.store, { get });
  }

  const firstStore = separateStore();
  const secondStore = separateStore();
  const first = claimHostedImageScan(firstStore, 'test', claim);
  const second = claimHostedImageScan(secondStore, 'test', claim);
  const outcomes = await Promise.all([first, second]);

  expect(readCount).toBe(2);
  expect(appendCount).toBe(2);
  expect(appendKinds).toContain('duplicate_saved');
  type ClaimOutcome = Awaited<ReturnType<typeof claimHostedImageScan>>;
  function outcomeStatus(outcome: ClaimOutcome) {
    return outcome.status;
  }
  const statuses = outcomes.map(outcomeStatus);
  statuses.sort();
  expect(statuses).toEqual(['claimed', 'unavailable']);
  const rows = await registrations();
  expect(rows).toHaveLength(2);
  expect(rows[1]!.event.type).toBe('mcp.image_scan_claimed');
  const savedClaim = hostedImageScanClaimedSchema.parse(rows[1]!.event.data);
  expect(savedClaim.claimantId).toHaveLength(36);
}

it('lets only the worker that saved a simultaneous claim scan',
  onlyOneSimultaneousCallerClaimsScan);

async function readsOnlyTheCurrentCheckingAttempt() {
  const serverId = await installed();
  const attempt = await readHostedImageScanAttempt(nats.store, 'test', serverId);
  expect(attempt).toEqual({ silo: 'test', serverId, attemptId: 1,
    imageDigest: digest, platform: 'linux/amd64', status: ImageStatus.Checking });
  expect(await readHostedImageScanAttempt(nats.store, 'other', serverId)).toBeUndefined();
  const saved = await writeTestAdmission(nats.store, 'test', result(serverId), now);
  expect(saved.status).toBe('appended');
  expect(await readHostedImageScanAttempt(nats.store, 'test', serverId)).toBeUndefined();
}
it('reads only the saved checking attempt without calling a scanner',
  readsOnlyTheCurrentCheckingAttempt);
async function recoversResult() {
  const serverId = await installed();
  const payload = result(serverId);
  const append = nats.store.append.bind(nats.store);
  async function lostReply(input: Parameters<typeof append>[0]): ReturnType<typeof append> {
    await append(input);
    throw new Error('Lost reply');
  }
  vi.spyOn(nats.store, 'append').mockImplementationOnce(lostReply);
  await expect(writeTestAdmission(nats.store, 'test', payload, now)).rejects.toThrow();
  expect((await writeTestAdmission(nats.store, 'test', payload, now)).status).toBe('appended');
  const changed = { ...payload, checks: { ...payload.checks,
    signature: { ...dated, engineVersion: '2' } } };
  expect((await writeTestAdmission(nats.store, 'test', changed, now)).status).toBe('conflict');
  const saved = await registrations();
  expect(saved).toHaveLength(2);
  expect(saved[1]?.event).toMatchObject({ type: imageChecked, source: 'models',
    principal: { kind: PrincipalKind.System, id: 'models' }, data: payload });
  const admission = await readHostedAdmission(nats.store, 'test', serverId, now);
  expect(admission).toMatchObject({ status: ImageStatus.Admitted });
}
it('recovers one saved models result after a lost reply and refuses changed retries', recoversResult);

const invalid = [
  { attemptId: 2 }, { imageDigest: 'b'.repeat(64) }, { platform: 'linux/arm64' },
  { serverId: 'unknown' },
  { checks: { signature: { ...dated, checkedAt: new Date(now.getTime() + 1).toISOString() } } },
  { checks: { signature: { ...dated,
    expiresAt: new Date(now.getTime() + 86_400_001).toISOString() } } },
  { checks: { malware: { ...scanned,
    databaseUpdatedAt: new Date(now.getTime() - 86_400_001).toISOString() } } },
  { checks: { signature: { verdict: 'not_run' } } },
  { checks: { signature: { ...dated, verdict: FailedCheck.Fail } } },
  { checks: { signature: { ...dated, reportDigest: undefined } } },
  { checks: { signature: { ...dated, engineVersion: undefined } } },
  { checks: { signature: { ...dated, expiresAt: undefined } } },
  { checks: { malware: { ...scanned, databaseDigest: undefined } } },
  { checks: { vulnerability: { ...scanned, databaseUpdatedAt: undefined } } },
];
async function refusesResult(patch: (typeof invalid)[number]) {
  const serverId = await installed();
  const valid = result(serverId);
  const checks = { ...valid.checks, ...patch.checks };
  const payload = { ...valid, ...patch, checks };
  expect((await writeTestAdmission(nats.store, 'test', payload, now)).status).toBe('conflict');
  const rows = await history(nats.store, `mcp-${serverId}`, 'test');
  expect(rows).toHaveLength(1);
  const event = { ...rows[0]!.event, type: imageChecked, data: payload,
    source: 'models', principal: { kind: PrincipalKind.System, id: 'models' },
    time: now.toISOString() };
  expect(foldHostedAdmission([...rows, { event, sequence: 99 }], 'test', serverId, now))
    .toMatchObject({ status: ImageStatus.Checking });
}
it.each(invalid)('refuses invalid writer and stored results %j', refusesResult);

async function expiresOldestDatabaseAndIgnoresSecondResult() {
  const serverId = await installed();
  const valid = result(serverId);
  const current = new Date();
  const malware = { ...scanned,
    databaseUpdatedAt: new Date(current.getTime() - 86_399_000).toISOString() };
  const payload = { ...valid, checks: { ...valid.checks, malware } };
  expect((await writeTestAdmission(nats.store, 'test', payload, current)).status).toBe('appended');
  const rows = await registrations();
  const boundary = new Date(current.getTime() + 1_000);
  expect(foldHostedAdmission(rows, 'test', serverId, new Date(boundary.getTime() - 1)))
    .toMatchObject({ status: ImageStatus.Admitted });
  expect(foldHostedAdmission(rows, 'test', serverId, boundary)).toMatchObject({ status: ImageStatus.Expired });
  const second = envelope('test', `mcp-${serverId}`, imageChecked, valid, 'second', now);
  expect(foldHostedAdmission([...rows, { event: second, sequence: 99 }], 'test', serverId, boundary))
    .toMatchObject({ status: ImageStatus.Expired });
}
it('expires at the oldest database boundary and ignores a second saved result',
  expiresOldestDatabaseAndIgnoresSecondResult);

async function serialisesDifferentResults() {
  const serverId = await installed();
  const first = result(serverId);
  const second = { ...first, checks: { ...first.checks,
    signature: { ...dated, engineVersion: '2' } } };
  const firstSave = writeTestAdmission(nats.store, 'test', first, now);
  const secondSave = writeTestAdmission(nats.store, 'test', second, now);
  const outcomes = await Promise.all([firstSave, secondSave]);
  expect(outcomes).toEqual(expect.arrayContaining([
    { status: SavedStatus.Appended }, { status: SavedStatus.Conflict },
  ]));
  expect(await registrations()).toHaveLength(2);
}
it('records only one result when different writers race', serialisesDifferentResults);

async function refusesForeignSilo() {
  const serverId = await installed();
  const outcome = await writeTestAdmission(nats.store, 'other', result(serverId), now);
  expect(outcome.status).toBe('conflict');
  expect(await registrations()).toHaveLength(1);
}
it('refuses to write a result for another silo', refusesForeignSilo);

async function refusesRemoteServer() {
  const serverId = 'remote';
  const data = { serverId, registeredBy: 'alice', kind: RegistrationKind.Remote, locator: 'https://example.com' };
  const event = envelope('test', `mcp-${serverId}`, 'mcp.server_registered', data);
  event.principal = { kind: PrincipalKind.Human, id: 'alice' };
  const saved = await nats.store.append({ event, expectedSequence: 0 });
  expect(saved.status).toBe('appended');
  const outcome = await writeTestAdmission(nats.store, 'test', result(serverId), now);
  expect(outcome.status).toBe('conflict');
  expect(await history(nats.store, 'mcp-remote', 'test')).toHaveLength(1);
}
it('refuses to write a result for a remote server', refusesRemoteServer);

async function recordsNonPassingResult(verdict: FailedCheck) {
  const serverId = await installed();
  const valid = result(serverId);
  const failed = { ...dated, verdict: FailedCheck.Fail, reasonCodes: ['unsigned'] };
  const receipt = verdict === FailedCheck.Fail ? failed : { ...dated, verdict: FailedCheck.Unavailable };
  const payload = { ...valid, checks: { ...valid.checks, signature: receipt } };
  const outcome = await writeTestAdmission(nats.store, 'test', payload, now);
  expect(outcome.status).toBe('appended');
  const expected = verdict === FailedCheck.Fail ? ImageStatus.Rejected : ImageStatus.Unavailable;
  const admission = await readHostedAdmission(nats.store, 'test', serverId, now);
  expect(admission).toMatchObject({ status: expected, checks: { signature: receipt } });
}
it.each(Object.values(FailedCheck))(
  'records a models result with a %s check', recordsNonPassingResult);

async function writesOnlyCurrentAttempt() {
  const serverId = await installed();
  const valid = result(serverId);
  const failed = { ...valid, checks: { ...valid.checks,
    signature: { ...dated, verdict: FailedCheck.Fail, reasonCodes: ['unsigned'] } } };
  expect((await writeTestAdmission(nats.store, 'test', failed, now)).status).toBe('appended');
  const rows = await registrations();
  const data = { serverId, attemptId: 2, imageDigest: digest, platform: 'linux/amd64',
    registrationRevision: rows[0]!.sequence, expectedSequence: rows[1]!.sequence };
  const event = envelope('test', `mcp-${serverId}`, 'mcp.image_check_requested', data,
    'recheck', now);
  event.principal = { kind: PrincipalKind.Human, id: 'alice' };
  const entry = { event, expectedSequence: rows[1]!.sequence };
  expect((await nats.store.append(entry)).status).toBe('appended');
  expect((await writeTestAdmission(nats.store, 'test', valid, now)).status).toBe('conflict');
  const next = { ...valid, attemptId: 2 };
  expect((await writeTestAdmission(nats.store, 'test', next, now)).status).toBe('appended');
  expect((await writeTestAdmission(nats.store, 'test', next, now)).status).toBe('appended');
  expect(await readHostedAdmission(nats.store, 'test', serverId, now))
    .toMatchObject({ status: ImageStatus.Admitted, attemptId: 2 });
  expect(await registrations()).toHaveLength(4);
}
it('keeps private result writes bound to the current requested attempt', writesOnlyCurrentAttempt);

async function refusesAlteredRequestHistory() {
  const serverId = await installed();
  const valid = result(serverId);
  const failed = { ...valid, checks: { ...valid.checks,
    signature: { ...dated, verdict: FailedCheck.Fail, reasonCodes: ['unsigned'] } } };
  await writeTestAdmission(nats.store, 'test', failed, now);
  const rows = await registrations();
  const data = { serverId, attemptId: 2, imageDigest: digest, platform: 'linux/amd64',
    registrationRevision: rows[0]!.sequence, expectedSequence: rows[1]!.sequence };
  const event = envelope('test', `mcp-${serverId}`, 'mcp.image_check_requested', data,
    'recheck', now);
  event.principal = { kind: PrincipalKind.Human, id: 'alice' };
  for (const patch of [{ serverId: 'other' }, { imageDigest: 'b'.repeat(64) },
    { platform: 'linux/arm64' }, { registrationRevision: 999 }, { expectedSequence: 999 },
    { attemptId: 3 }, { attemptId: 1 }]) {
    const altered = { event: { ...event, data: { ...data, ...patch } }, sequence: 99 };
    expect(foldHostedAdmission([...rows, altered], 'test', serverId, now))
      .toMatchObject({ status: ImageStatus.Rejected, attemptId: 1 });
  }
  const system = { event: { ...event, principal: { kind: PrincipalKind.System, id: 'models' } },
    sequence: 99 };
  expect(foldHostedAdmission([...rows, system], 'test', serverId, now))
    .toMatchObject({ status: ImageStatus.Rejected, attemptId: 1 });
  expect(foldHostedAdmission([...rows, rows[0]!], 'test', serverId, now)).toBeUndefined();
}
it('ignores altered request identities and refuses replaced registrations during replay',
  refusesAlteredRequestHistory);
