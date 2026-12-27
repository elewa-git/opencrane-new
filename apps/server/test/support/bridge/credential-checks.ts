/** @file Check which connection received the held turn when Server replaced an expired credential. */

import { setTimeout as delay } from 'node:timers/promises';
import { expect, vi } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { SessionExample } from '../../../../../tests/fixtures/computer/src/examples/session-examples.ts';
import type { expiryChannel } from './expiry.ts';
import { textInputTag } from './replay.ts';

type Connection = Awaited<ReturnType<typeof expiryChannel>>;
const connectionLimitMs = 2000;
const credentialExpiryTimerToleranceMs = 5;
const repeatPollDelayMs = 800;

/** Require the original socket to close before the held message reaches the fresh connection. */
export async function expectReplacement(connection: Connection)
{
  const { connections, credentials, delivered } = connection;
  const closedAt = await connection.expired;
  expect(delivered).toEqual([]);
  const first = credentials[0]!;
  expect(connections).toEqual([first.value]);
  // Allow timer clock rounding. Node's timer can run before Date.now() advances by 1 ms.
  expect(first.expiresAt - closedAt).toBeLessThanOrEqual(credentialExpiryTimerToleranceMs);

  function reconnected()
  {
    expect(connections).toHaveLength(2);
  }

  const options = { timeout: connectionLimitMs };
  await vi.waitFor(reconnected, options);
  expect(credentials).toHaveLength(2);
  const second = credentials[1]!;
  expect(connections).toEqual([first.value, second.value]);
  expect(second.value).not.toBe(first.value);
  expect(second.expiresAt).toBeGreaterThan(Date.now());
}

/** Preserve the entire input object so any extra fields or repeated delivery fail the check. */
export async function finishHeldTurn(connection: Connection)
{
  function delivered()
  {
    return connection.delivered.length > 0;
  }

  await until(delivered, connectionLimitMs);
  await delay(repeatPollDelayMs);
  expect(connection.delivered).toEqual([[{ type: textInputTag, text: 'Hello', text_elements: [] }]]);
  expect(connection.deliveryCredentials).toEqual([connection.credentials[1]!.value]);
  const turn = { status: SessionExample.Completed };
  const notification = { method: SessionExample.FinishTurn, params: { threadId: 'thread', turn } };
  connection.channel.notification(notification);
}
