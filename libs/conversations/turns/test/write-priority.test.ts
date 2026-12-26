/** @file Pin the order of Stop and report writes when a save waits or fails. */
import { assert, expect, it } from 'vitest';

import { chatWrite } from '../src/write-priority.ts';

const WriteExample = {
  Report: 'report',
  Stop: 'stop',
} as const;
const firstSubject = 'conversation-one';
const secondSubject = 'conversation-two';
const failure = 'Append failed';
const savedReceipt = 'saved';
const deadlineMs = 2000;
type Attempt = typeof WriteExample[keyof typeof WriteExample];

async function releasesWaitersAfterFailure(kind: Attempt)
{
  const store = {};
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  async function failAppend()
  {
    entered.resolve();
    await release.promise;
    throw new Error(failure);
  }

  let saved = false;
  function saveWaitingAppend()
  {
    saved = true;
    return Promise.resolve(savedReceipt);
  }

  const failing = chatWrite(store, firstSubject, kind, failAppend);
  const assertion = expect(failing);
  const rejected = assertion.rejects.toThrow(failure);
  await entered.promise;
  const waitingKind = kind === WriteExample.Report ? WriteExample.Stop : WriteExample.Report;
  const waiting = chatWrite(store, firstSubject, waitingKind, saveWaitingAppend);
  await Promise.resolve();
  assert.isFalse(saved);
  release.resolve();
  await rejected;
  assert.strictEqual(await waiting, savedReceipt);
}

async function keepsStopsInDifferentChatsIndependent()
{
  const store = {};
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  async function holdReport()
  {
    entered.resolve();
    await release.promise;
  }

  function saveStop()
  {
    return Promise.resolve(savedReceipt);
  }

  const report = chatWrite(store, firstSubject, WriteExample.Report, holdReport);
  await entered.promise;
  const firstStop = chatWrite(store, firstSubject, WriteExample.Stop, saveStop);
  try {
    const secondStop = chatWrite(store, secondSubject, WriteExample.Stop, saveStop);
    assert.strictEqual(await secondStop, savedReceipt);
    const separateStore = {};
    const independent = chatWrite(separateStore, firstSubject, WriteExample.Stop, saveStop);
    assert.strictEqual(await independent, savedReceipt);
  } finally {
    release.resolve();
    await report;
    assert.strictEqual(await firstStop, savedReceipt);
  }
}

async function givesStopTheNextWrite()
{
  const store = {};
  const releaseReport = Promise.withResolvers<void>();
  const releaseStop = Promise.withResolvers<void>();
  const startedStop = Promise.withResolvers<void>();
  const order: Attempt[] = [];

  async function firstReport()
  {
    order.push(WriteExample.Report);
    await releaseReport.promise;
  }

  async function stopTurn()
  {
    order.push(WriteExample.Stop);
    startedStop.resolve();
    await releaseStop.promise;
  }

  function laterReport()
  {
    order.push(WriteExample.Report);
    return Promise.resolve();
  }

  const first = chatWrite(store, firstSubject, WriteExample.Report, firstReport);
  const stop = chatWrite(store, firstSubject, WriteExample.Stop, stopTurn);
  const later = chatWrite(store, firstSubject, WriteExample.Report, laterReport);
  try {
    assert.deepEqual(order, [WriteExample.Report]);
    releaseReport.resolve();
    await startedStop.promise;
    assert.deepEqual(order, [WriteExample.Report, WriteExample.Stop]);
  } finally {
    releaseReport.resolve();
    releaseStop.resolve();
    await Promise.all([first, stop, later]);
  }
  assert.deepEqual(order, [WriteExample.Report, WriteExample.Stop, WriteExample.Report]);
}

const choices = [WriteExample.Report, WriteExample.Stop] as const;
const failureCase = it.each(choices);
failureCase('releases waiters after a failed %s append', releasesWaitersAfterFailure, deadlineMs);
it('lets other chats and stores save Stop independently',
  keepsStopsInDifferentChatsIndependent, deadlineMs);
it('saves an active report before Stop and holds later reports until Stop finishes',
  givesStopTheNextWrite, deadlineMs);
