/** @file Check how the test Gateway records usage when the event store refuses one kind of event. */

import assert from 'node:assert/strict';

import { vi } from 'vitest';
import { z } from 'zod';

import { until } from '@opencrane/authz-fixture';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';

import type { UsageFixture } from './fixture.types.ts';

/** Use the isolated test installation for the writer and all saved evidence. */
export const silo = 'test';

/** Identify an alert in the saved history and when simulating a failed write. */
export const securityAlert = 'security.alert_raised';

/** Match the ID of an approved tool or model call to the original permission event. */
export const decisionRecord = 'decision.recorded';

const unavailable = 'unavailable';

/** Fail only the event under test. Restore the returned spy even after an assertion fails. */
export function interruptAppends(
  setup: UsageFixture, type: typeof securityAlert | typeof decisionRecord, message: string,
)
{
  const store = setup.nats.store;
  const append = store.append.bind(store);
  const event = z.object({ type: z.literal(type) });

  /** Let the actor continue to save records from other streams. */
  function refuseEvent(command: AppendCommand): Promise<AppendResult>
  {
    const parsed = event.safeParse(command.event);
    if (parsed.success)
    {
      const failure = { status: unavailable, cause: new Error(message) } as const;
      return Promise.resolve(failure);
    }
    return append(command);
  }

  const spy = vi.spyOn(store, 'append');
  spy.mockImplementation(refuseEvent);
  return spy;
}

/** Wait for the single admission before reading the audit projection for that call. */
export async function admittedRequest(setup: UsageFixture)
{
  /** Ignore incomplete permission checks while the Gateway still has the request. */
  function admitted()
  {
    return setup.admitted.length === 1;
  }

  await until(admitted);
  const requestId = setup.admitted[0];
  assert.ok(requestId);
  return requestId;
}
