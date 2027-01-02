/** @file Attach a real Computer channel and its report journal to a local test listener. */

import type { Server } from 'node:http';
import { computerListener } from '../../../../../tests/fixtures/computer/src/computer-bridge.ts';
import { bridgeChannel } from '../../../src/bridge/channel.ts';
import { approvalHolds } from '../../../src/turns/approval-holds.ts';
import type { TurnDriver } from '../../../src/turns/driver/turn-driver.types.ts';

/**
 * Prepare the Computer side before Server connects. Call listen to open the socket.
 * Close the current channel before restoring it from the same journal and driver.
 * The test owns the listener until it closes the server.
 */
export function computerChannel(
  driver: TurnDriver,
  server?: Server,
  approvals?: ReturnType<typeof approvalHolds>,
)
{
  const listener = computerListener(server);
  const restore = bridgeChannel.bind(undefined, listener.server, driver, approvals);
  const channel = restore();
  return { ...listener, channel, restore };
}

/** Keep an approval available for settlement while the Server test reconnects. */
export function pendingApprovals()
{
  function waiting()
  {
    return true;
  }
  function renew()
  {
    return Promise.resolve();
  }
  return approvalHolds({ waiting, renew });
}
