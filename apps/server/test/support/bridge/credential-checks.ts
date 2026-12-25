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
  const pending = expect(delivered);
  pending.toEqual([]);
  const first = credentials[0]!;
  const initialConnection = expect(connections);
  initialConnection.toEqual([first.value]);
  // Allow timer clock rounding. Node's timer can run before Date.now() advances by 1 ms.
  const expiry = expect(first.expiresAt - closedAt);
  expiry.toBeLessThanOrEqual(credentialExpiryTimerToleranceMs);

  function reconnected()
  {
    const sockets = expect(connections);
    sockets.toHaveLength(2);
  }

  const options = { timeout: connectionLimitMs };
  await vi.waitFor(reconnected, options);
  const issued = expect(credentials);
  issued.toHaveLength(2);
  const second = credentials[1]!;
  const received = expect(connections);
  received.toEqual([first.value, second.value]);
  const replacement = expect(second.value);
  replacement.not.toBe(first.value);
  const validUntil = expect(second.expiresAt);
  validUntil.toBeGreaterThan(Date.now());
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
  const messages = expect(connection.delivered);
  messages.toEqual([[{ type: textInputTag, text: 'Hello', text_elements: [] }]]);
  const bearers = expect(connection.deliveryCredentials);
  bearers.toEqual([connection.credentials[1]!.value]);
  const turn = { status: SessionExample.Completed };
  const notification = { method: SessionExample.FinishTurn, params: { threadId: 'thread', turn } };
  connection.channel.notification(notification);
}
