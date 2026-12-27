/** @file Check the exact manifest written at startup and reject invalid active workers. */

import assert from 'node:assert/strict';

import { it } from 'vitest';

import { checkHandlers } from '@opencrane/handlers-subscriptions/registration';
import type { RegisteredSubscription } from '@opencrane/handlers-subscriptions/types';

const personalKey: RegisteredSubscription = {
  name: 'prepare-personal-key',
  eventTypes: ['member.joined', 'silo.owner_bootstrapped'],
};
const departure: RegisteredSubscription = {
  name: 'cleanup-departure',
  eventTypes: ['member.removed'],
};

/** Keep the catalogue order within a job and sort the jobs without changing the caller's list. */
function orderedManifest()
{
  const handlers = [personalKey, departure];
  const manifest = checkHandlers(handlers);
  const expected = '[{"name":"cleanup-departure","eventTypes":["member.removed"]},' +
    '{"name":"prepare-personal-key","eventTypes":["member.joined","silo.owner_bootstrapped"]}]';
  assert.equal(manifest, expected);
  assert.equal(handlers[0], personalKey);
  assert.equal(checkHandlers([]), '[]');
}

/** Fail before starting the queue when a job appears twice. */
function duplicateJob()
{
  function registerTwice()
  {
    return checkHandlers([departure, departure]);
  }

  const error = { message: 'Duplicate handler or subscriptions differ from catalogue' };
  assert.throws(registerTwice, error);
}

/** Refuse a changed subscription even if it would match the same set during an upgrade. */
function changedSubscription(eventTypes: string[])
{
  const changed = { ...personalKey, eventTypes };
  function startWithChanges()
  {
    return checkHandlers([changed]);
  }

  const error = { message: 'Duplicate handler or subscriptions differ from catalogue' };
  assert.throws(startWithChanges, error);
}

/** Inspect the actual subscribed events, even when the array serialises differently. */
function customSerialisation()
{
  function reportCatalogue()
  {
    return ['member.removed'];
  }

  const eventTypes = ['member.joined'];
  const serialiser = { toJSON: reportCatalogue };
  Object.assign(eventTypes, serialiser);
  const changed = { ...departure, eventTypes };
  function registerDifferentEvent()
  {
    return checkHandlers([changed]);
  }

  const error = { message: 'Duplicate handler or subscriptions differ from catalogue' };
  assert.throws(registerDifferentEvent, error);
}

const invalidLists: [string[]][] = [
  [['silo.owner_bootstrapped', 'member.joined']],
  [['member.joined']],
  [['member.joined', 'member.joined']],
  [['member.joined', 'silo.owner_bootstrapped', 'member.removed']],
];

it('writes the exact sorted manifest and keeps the worker order', orderedManifest);
it('refuses to start a duplicate job', duplicateJob);
it.each(invalidLists)('refuses different active subscriptions %j', changedSubscription);
it('checks actual events before serialising the manifest', customSerialisation);
