/// <reference lib="dom" />
/** @file Measure live viewing and access revocation over repeated browser sessions. */
import './journey-entry.ts';
import { requireStandInJourney } from './journey-guard.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadavg } from 'node:os';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { APIResponse, Page } from 'playwright';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { loadAuthConfig } from '@opencrane/auth/config';
import { memberAuthorisation } from '@opencrane/authz/members';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { models } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { authEnv, directory, readEnv } from './config.ts';
import { secondary, stackId } from './identity.ts';
import { browserSessions } from './browser-signin.ts';
import { browserViewTimings, collectViewTimings, type BrowserViewTiming }
  from './live-view-timings.ts';
import { browserLiveViewJourney } from './browser-live-view.ts';
import { measureFirstReplyDelta } from './live-view-reply-timing.ts';

assert(secondary, 'Repeated qualification requires a claimed secondary stack');
const settings = await readEnv('settings');
requireStandInJourney(settings);
const argumentsList = process.argv.slice(2);
const quiet = argumentsList.includes('--quiet');
const outputArgument = argumentsList.find(argument => argument !== '--quiet');
const output = outputArgument ?? 'docs/process/i77-live-view';
const cpuPressureLimit = quiet ? 10 : 20;
await mkdir(output, { recursive: true });
const binding = await readEnv('binding');
const silo = settings['SILO_ID']!, origin = settings['ORIGIN']!;
const member = 'zitadel-member', admin = 'zitadel-owner';
const config = loadAuthConfig(await authEnv());
const events = await connectEventStore(await readEnv('command'));
const db = connectProjectionDb((await readEnv('server'))['DATABASE_URL']!, error => { throw error; });
const auth = memberAuthorisation({ silo, apiUrl: binding['OPENFGA_API_URL']!, storeId: binding['OPENFGA_STORE_ID']!, authorizationModelId: binding['OPENFGA_MODEL_ID']! });
let browser: Awaited<ReturnType<typeof browserSessions>> | undefined;
/** Stop the run if a required observation does not arrive before its deadline. */
async function until(check: () => Promise<boolean> | boolean, label: string) {
  const deadline = Date.now() + 120_000;
  while (!await check()) { assert(Date.now() < deadline, label); await delay(50); }
}
/** Save a fixture event only if its stream has not changed since the last read. */
async function append(type: string, subject: string, data: EventPayload) {
  const event = envelope(silo, subject, type, data);
  const result = await events.store.append({ event, expectedSequence: (await history(events.store, subject, silo)).at(-1)?.sequence ?? 0 });
  assert.equal(result.status, 'appended');
}
/** Read the ten-second CPU pressure average reported by Linux. */
async function cpuPressureSomeAvg10() {
  const pressure = await readFile('/proc/pressure/cpu', 'utf8');
  const someLine = pressure.split('\n').find((line) => line.startsWith('some '));
  assert(someLine, 'CPU pressure has a some line');
  const avg10 = someLine.match(/(?:^| )avg10=([\d.]+)/u)?.[1];
  assert(avg10, 'CPU pressure has avg10');
  return Number(avg10);
}
/** Wait for spare CPU capacity before collecting browser timings. */
async function waitForLowCpuPressure(limit: number) {
  const deadline = Date.now() + 120_000;
  let avg10 = await cpuPressureSomeAvg10();
  while (avg10 >= limit && Date.now() < deadline) {
    await delay(1000);
    avg10 = await cpuPressureSomeAvg10();
  }
  return avg10;
}
/** Match a recorded stop reason to its expected WebSocket close code. */
function closeCodeForStopReason(reason: unknown): number | null {
  if (reason === 'access_changed' || reason === 'expired') return 4003;
  if (reason === 'unavailable') return 4503;
  if (reason === 'slow_viewer') return 1013;
  if (reason === 'disconnected' || reason === 'upstream' || reason === 'protocol' ||
    reason === 'shutdown') return 1000;
  return null;
}
type BrowserSessionMeasurement = {
  label: string;
  conversationId: string;
  sessionId: string;
  count: number;
  durationMs: number[];
  revokeToClearMs?: number;
};
/** Compare the browser timings with the server’s access checks for one viewer. */
function sessionSummary(label: string, sessionId: string,
  browserSession: BrowserSessionMeasurement | undefined,
  timingRecords: Record<string, unknown>[], revokedAtTime: string) {
  /** Find the event that ended this view. */
  function isStop(record: Record<string, unknown>) {
    return record['stage'] === 'stop';
  }
  /** Recover the admission outcome when the socket never opened. */
  function isUpgrade(record: Record<string, unknown>) {
    return record['stage'] === 'websocket_upgrade';
  }
  const stop = timingRecords.find(isStop);
  const upgrade = timingRecords.find(isUpgrade);
  const stopReason = stop?.['outcome'] ?? upgrade?.['outcome'];
  /** Count only the checks that renew or refuse the viewer’s access. */
  function isLeaseCheck(record: Record<string, unknown>) {
    return record['stage'] === 'lease_check';
  }
  const leaseChecks = timingRecords.filter(isLeaseCheck);
  const checksByBoundary: Record<string, number> = {};
  for (const check of leaseChecks) {
    const boundary = typeof check['boundary'] === 'string' ? check['boundary'] : 'none';
    const outcome = typeof check['outcome'] === 'string' ? check['outcome'] : 'unknown';
    const result = `${boundary}:${outcome}`;
    checksByBoundary[result] = (checksByBoundary[result] ?? 0) + 1;
  }
  const revokedAt = Date.parse(revokedAtTime);
  /** Detect a refusal that came before access was revoked. */
  function deniedEarly(check: Record<string, unknown>) {
    if (check['outcome'] !== 'denied') return false;
    if (!Number.isFinite(revokedAt)) return true;
    const checkedAt = typeof check['time'] === 'number'
      ? check['time'] : Date.parse(String(check['time']));
    return checkedAt < revokedAt;
  }
  const earlyDenials = leaseChecks.filter(deniedEarly);
  const deniedBeforeRevoke = earlyDenials.length;
  const closeCode = stop ? closeCodeForStopReason(stopReason) : null;
  let upgradeStatus: number | undefined;
  if (!stop && (upgrade?.['outcome'] === 'access_changed' || upgrade?.['outcome'] === 'denied')) {
    upgradeStatus = 403;
  }
  const pauseCount = browserSession?.count ?? null;
  const pauseDurationMs = browserSession?.durationMs ?? null;
  const revokeToClearMs = browserSession?.revokeToClearMs ?? null;
  return {
    label,
    sessionId,
    stopReason,
    closeCode,
    ...(upgradeStatus === undefined ? {} : { upgradeStatus }),
    checksByBoundary,
    deniedBeforeRevoke,
    pauseCount,
    pauseDurationMs,
    revokeToClearMs,
    timingRecords,
  };
}
/** Reject a run missing browser evidence for any expected session. */
function assertViewerEvidence(timings: BrowserViewTiming[],
  sessions: BrowserSessionMeasurement[]) {
  assert.equal(sessions.length, 2);
  assert.notEqual(sessions[0]?.sessionId, sessions[1]?.sessionId);
  for (const session of sessions) {
    /** Match the admission response to this conversation and session. */
    function isAdmission(timing: BrowserViewTiming) {
      return timing.conversationId === session.conversationId &&
        timing.sessionId === session.sessionId && timing.stage === 'admission_response';
    }
    /** Match the WebSocket close to this conversation and session. */
    function isSocketClose(timing: BrowserViewTiming) {
      return timing.conversationId === session.conversationId &&
        timing.stage === 'browser_socket_closed';
    }
    assert(timings.some(isAdmission), `Record admission for ${session.label}`);
    assert(timings.some(isSocketClose), `Record socket closure for ${session.label}`);
  }
}

/** Combine the browser and server measurements for the current run. */
async function collectSessions(run: number, timings: BrowserViewTiming[],
  measured: BrowserSessionMeasurement[], revokedAtTime: string) {
  const sessions: ReturnType<typeof sessionSummary>[] = [];
  for (const timing of timings) {
    if (timing.stage !== 'admission_response' || !timing.sessionId) continue;
    const sessionId = timing.sessionId;
    /** Find the browser sample for the server session being summarised. */
    function isMeasured(session: BrowserSessionMeasurement) {
      return session.sessionId === sessionId;
    }
    const browserSession = measured.find(isMeasured);
    const number = sessions.length + 1;
    const label = browserSession?.label ?? `viewer ${number}`;
    const suffix = number === 1 ? '' : `-${number}`;
    const timingOutput = `${output}/run-${run}-timings${suffix}.jsonl`;
    const timingRecords = await collectViewTimings(sessionId, timingOutput);
    const summary = sessionSummary(label, sessionId, browserSession, timingRecords, revokedAtTime);
    sessions.push(summary);
  }
  return sessions;
}

/** Measure how long the server waited for CPU time. */
async function serverRunDelay() {
  const pidLine = await readFile(`${directory}/server.pid`, 'utf8');
  const pid = pidLine.split(' ')[0];
  assert(pid, 'Secondary server PID is recorded');
  const schedstat = await readFile(`/proc/${pid}/schedstat`, 'utf8');
  const runDelay = schedstat.trim().split(/\s+/u)[1];
  assert(runDelay, 'Server schedstat has a run-delay field');
  return BigInt(runDelay);
}
try {
  browser = await browserSessions(config, origin);
  // The broad startup journey can fail before its fixture members have joined.
  for (const [memberId, role] of [[admin, 'admin'], [member, 'member']] as const) {
    if ((await db.db.query("SELECT 1 FROM members WHERE member_id=$1 AND status='joined'", [memberId])).rows.length) continue;
    const sessionName = memberId === admin ? 'owner' : 'member';
    const identity: { sub: string; cookie: string } = browser.sessions.get(sessionName)!;
    const invitationId = randomUUID();
    await append('member.invited', `member-${memberId}`, { memberId, role, invitationId,
      email: `${memberId}@example.test`, invitedBy: 'dev-only-bootstrap',
      invitedIdentity: { issuer: config.issuerUrl, sub: identity.sub }, expiresAt: new Date(Date.now() + 3600_000).toISOString() });
    const response: Response = await fetch(`${origin}/members/join`, { method: 'POST',
      headers: { origin, cookie: identity.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ memberId, invitationId, commandId: randomUUID(), displayName: memberId }) });
    assert.equal(response.status, 200);
    await until(async () => (await auth.check(memberId, 'member')).allowed, 'member joined');
  }
  let computer: { assistant_id: string; computer_id: string; generation: number } | undefined;
  await until(async () => {
    computer = (await db.db.query<{ assistant_id: string; computer_id: string; generation: number }>(
      "SELECT assistant_id, computer_id, generation FROM computers WHERE owner_id=$1 AND status='ready'", [member])).rows[0];
    return Boolean(computer);
  }, 'member computer ready');
  assert(computer, 'Fresh stack member has a ready computer');
  await until(async () => (await Promise.all(models.filter(model => !model.retired).flatMap(model => [
    auth.use('person', member, 'model', model.id), auth.use('assistant', computer!.assistant_id, 'model', model.id),
  ]))).every(result => result.allowed), 'member and assistant model grants');
  for (let run = 1; run <= 10; run++) {
    const cpuPressureSomeAvg10 = await waitForLowCpuPressure(cpuPressureLimit);
    const serverRunDelayBefore = await serverRunDelay();
    const page: Page = browser.memberPages[(run - 1) % 2]!;
    const width = page.viewportSize()!.width, started = performance.now(), beforeLoad = loadavg();
    let result = 'PASS', failure: string | undefined;
    let journeySessions: BrowserSessionMeasurement[] = [];
    let revokedAtTime = '';
    const conversationId = randomUUID();
    const stopTimings = browserViewTimings(page);
    const stopReplyTiming = measureFirstReplyDelta(page);
    let browserTimings: BrowserViewTiming[];
    let replyTimings: ReturnType<typeof stopReplyTiming>;
    try {
      assert(cpuPressureSomeAvg10 < cpuPressureLimit,
        `CPU pressure remained at or above ${cpuPressureLimit}%`);
      const response: APIResponse = await page.request.post(`${origin}/api/conversations`, { headers: { origin },
        data: { id: randomUUID(), conversationId, assistantId: computer.assistant_id } });
      assert.equal(response.status(), 200);
      await until(async () => (await auth.conversation(member, conversationId, 'read')).allowed, 'conversation projected');
      await page.goto(`${origin}/workspace?conversation=${conversationId}`);
      await page.getByRole('textbox', { name: 'Message your agent' }).waitFor();
      await page.waitForFunction(() => !document.querySelector('.skeleton'));
      const view = { member, admin, silo, store: events.store, append, until };
      const journeyReceipt = await browserLiveViewJourney(page, origin, computer!, view);
      journeySessions = journeyReceipt.sessions;
      revokedAtTime = journeyReceipt.revokedAtTime;
      browserTimings = stopTimings();
      replyTimings = stopReplyTiming();
      assertViewerEvidence(browserTimings, journeySessions);
      const second = journeySessions[1]!;
      const reply = replyTimings.get(second.conversationId);
      assert(reply && reply.firstDeltaMs !== null, 'Record the reply in the second chat');
      await writeFile(`${output}/run-${run}.json`, JSON.stringify(journeyReceipt, null, 2) + '\n');
    } catch (error) {
      browserTimings = stopTimings();
      replyTimings = stopReplyTiming();
      if (cpuPressureSomeAvg10 >= cpuPressureLimit) {
        result = 'LOADED';
        failure = `CPU pressure some avg10 was ${cpuPressureSomeAvg10}%`;
      } else {
        result = 'FAIL';
        failure = error instanceof Error ? error.message : String(error);
        await page.screenshot({ path: `${output}/run-${run}-failure.png` });
        process.exitCode = 1;
      }
    }
    const serverRunDelayAfter = await serverRunDelay();
    const browserJson = JSON.stringify(browserTimings, null, 2);
    await writeFile(`${output}/run-${run}-browser.json`, browserJson + '\n');
    const sessions = await collectSessions(run, browserTimings, journeySessions, revokedAtTime);
    const secondChat = journeySessions[1]?.conversationId;
    const replyTiming = secondChat ? replyTimings.get(secondChat) ?? null : null;
    const receipt = {
      conversationId, sessions, replyTiming, date: new Date().toISOString(), run, width, stackId,
      result, beforeLoad,
      cpuPressureSomeAvg10, serverRunDelayDelta: String(serverRunDelayAfter - serverRunDelayBefore),
      afterLoad: loadavg(),
      durationMs: Math.round(performance.now() - started), ...(failure ? { failure } : {}),
    };
    await appendFile(`${output}/runs.jsonl`, JSON.stringify(receipt) + '\n');
    console.log(JSON.stringify(receipt));
  }
} finally {
  try { await browser?.close(); }
  finally { await events.close(); await db.close(); }
}
