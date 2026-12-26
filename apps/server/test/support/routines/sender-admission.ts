/** @file Admit a run and change its access while the worker waits for its Computer. */

import { routineEvent as record } from './history/routine-event.ts';
import { expect } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { input, selection, SenderIdentity, SenderTurn } from './sender-identity.ts';
import { advanceRoutineFixtureClock, sendWithFixtureTime } from './delivery/routine-sender-clock.ts';
import { createRoutineSender, inspectRoutineSender } from '../../../src/routines/delivery/routine-sender.ts';
import { grantStream } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import { routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { admitRoutineActivation, readRoutineActivation } from '../../../src/routines/preparation/routine-activation.ts';
import { nats, preparedComputer, advanceWorkerTime, loseWorker, worker } from './sender-fixture.ts';

/** Keep the same attempt across admission, inspection and retries. */
const senderAttempt = 'sender-attempt';

/** Change one access condition while the worker waits. */
const AccessChange = {
  Expire: 'expiry',
  ReplaceWorker: 'worker',
  RemoveMember: 'member',
  RevokeGrant: 'grant',
  ReplaceComputer: 'computer',
} as const;

/** Expect the worker to have sent its turn before exercising Stop. */
const sent = 'sent';

export function admit()
{
  return admitRoutineActivation(nats.store, worker(), input, selection, senderAttempt);
}

export function inspect(senderAttemptId = senderAttempt)
{
  return inspectRoutineSender(nats.store, worker(), input, selection, senderAttemptId);
}

export function savedActivation()
{
  return readRoutineActivation(nats.store, worker(), input, selection, senderAttempt);
}

export async function changes(kind: string)
{
  if (kind === AccessChange.Expire) {
    advanceWorkerTime(60_000);
  } else if (kind === AccessChange.ReplaceWorker) {
    loseWorker();
  } else if (kind === AccessChange.RemoveMember) {
    await nats.seed([record('removed', 'member-alice', 'member.removed',
      { memberId: 'alice', removedBy: 'admin' })]);
  } else if (kind === AccessChange.RevokeGrant) {
    await nats.seed([record('revoked', grantStream(SenderIdentity.Model, 'gpt-6.1-sol'), 'grant.revoked',
      { resourceType: SenderIdentity.Model, resourceId: 'gpt-6.1-sol', granteeKind: SenderIdentity.Member,
        granteeId: 'alice', revokedBy: 'admin' })]);
  } else if (kind === AccessChange.ReplaceComputer) {
    await nats.seed([record('replacement', 'computer-sales-assistant', 'computer.ready',
      { assistantId: 'sales-assistant', computerId: SenderIdentity.Computer, generation: 2 })]);
  } else {
    await nats.seed([routine(kind)]);
  }
}

export function sender(enabled = true, replay = false)
{
  function confirmCompany()
  {
    return Promise.resolve();
  }
  function confirmCredentialUse(_authorisedVersion: string)
  {
    return Promise.resolve('1');
  }
  const options = { enabled, replay, confirmCompany,
    configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
    confirmCredentialUse };
  return createRoutineSender(options, nats.store, worker(), input, selection,
    senderAttempt);
}

export async function savedStarts()
{
  const rows = await history(nats.store, 'computer-sales-assistant', 'test');
  function started(row: typeof rows[number])
  {
    return row.event.type === SenderTurn.Started;
  }
  return rows.filter(started);
}

export function advanceWake()
{
  advanceWorkerTime(14_000);
  advanceRoutineFixtureClock(14_000);
}

export async function startRunning()
{
  const receipt = await sendWithFixtureTime(sender, preparedComputer.wake);
  const delivery = expect(receipt);
  delivery.toEqual({ status: sent });
  await until(preparedComputer.executed);
  return preparedComputer.wake();
}
