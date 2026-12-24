/** @file Admit a run and change its access while the worker waits for its Computer. */

import { routineEvent as record } from '../routine-event.ts';
import { expect } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { input, selection } from './sender-identity.ts';
import { advanceRoutineFixtureClock, sendWithFixtureTime } from '../routine-sender-clock.ts';
import { createRoutineSender, inspectRoutineSender } from '../../../src/routine-sender.ts';
import { grantStream } from '@opencrane/authz';
import { history } from '@opencrane/event-store/event-history';
import { routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { admitRoutineActivation, readRoutineActivation } from '../../../src/routine-activation.ts';
import { nats, preparedComputer, advanceWorkerTime, loseWorker, worker } from './sender-fixture.ts';

export function admit()
{
  return admitRoutineActivation(nats.store, worker(), input, selection, 'sender-attempt');
}

export function inspect(senderAttemptId = 'sender-attempt')
{
  return inspectRoutineSender(nats.store, worker(), input, selection, senderAttemptId);
}

export function savedActivation()
{
  return readRoutineActivation(nats.store, worker(), input, selection, 'sender-attempt');
}

export async function changes(kind: string)
{
  if (kind === 'expiry') {
    advanceWorkerTime(60_000);
  } else if (kind === 'worker') {
    loseWorker();
  } else if (kind === 'member') {
    await nats.seed([record('removed', 'member-alice', 'member.removed',
      { memberId: 'alice', removedBy: 'admin' })]);
  } else if (kind === 'grant') {
    await nats.seed([record('revoked', grantStream('model', 'gpt-6.1-sol'), 'grant.revoked',
      { resourceType: 'model', resourceId: 'gpt-6.1-sol', granteeKind: 'member',
        granteeId: 'alice', revokedBy: 'admin' })]);
  } else if (kind === 'computer') {
    await nats.seed([record('replacement', 'computer-sales-assistant', 'computer.ready',
      { assistantId: 'sales-assistant', computerId: 'computer', generation: 2 })]);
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
    'sender-attempt');
}

export async function savedStarts()
{
  const rows = await history(nats.store, 'computer-sales-assistant', 'test');
  function started(row: typeof rows[number])
  {
    return row.event.type === 'computer.turn_started';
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
  delivery.toEqual({ status: 'sent' });
  await until(preparedComputer.executed);
  return preparedComputer.wake();
}
