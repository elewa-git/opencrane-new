/** @file Run the reviewed Gateway on temporary test ports without loading an application. */

import { spawn } from 'node:child_process';

import { observeGateway, prepareGateway } from '@opencrane/models-gateway-runtime/gateway-process';
import type {
  GatewayChild, GatewaySettings, RunningGateway,
} from '@opencrane/models-gateway-runtime/types';

const startupWindowMs = 5_000;
const addressInUse = /address (?:already )?in use/iu;
const longestBindFailure = 'address already in use';

/**
 * A different test run can answer both readiness probes on the same ports.
 * Require the pinned binary to report its own listener before returning the child.
 */
function watchListener(child: GatewayChild, port: number)
{
  const marker = `proxy::gateway\tstarted bind\tbind="bind/${port}"`;
  const ready = Promise.withResolvers<boolean>();
  let previous = '';
  let errorTail = '';
  let conflict = false;

  /** Keep only enough text to match a bind message divided across two writes. */
  function inspect(chunk: Buffer)
  {
    const text = previous + chunk.toString('utf8');
    if (text.includes(marker))
      ready.resolve(true);

    previous = text.slice(-marker.length);
  }

  /** Report a known bind conflict without forwarding private output to the test runner. */
  function checkConflict(chunk: Buffer)
  {
    const text = errorTail + chunk.toString('utf8');
    if (addressInUse.test(text))
      conflict = true;

    errorTail = text.slice(-longestBindFailure.length);
  }

  /** Fail if the process exits or never reports its own listener during startup. */
  function unavailable()
  {
    ready.resolve(false);
  }
  child.stdout.on('data', inspect);
  child.stderr.on('data', checkConflict);
  child.once('close', unavailable);
  const timeout = setTimeout(unavailable, startupWindowMs);

  /** Keep the normal usage and diagnostic readers running after the startup check. */
  function release()
  {
    clearTimeout(timeout);
    child.stdout.off('data', inspect);
    child.stderr.off('data', checkConflict);
    child.off('close', unavailable);
  }

  /** Stop an unconfirmed child before handing a failed launch back to the fixture. */
  async function confirm(gateway: RunningGateway)
  {
    if (await ready.promise && gateway.healthy())
      return gateway;

    await gateway.stop();
    if (conflict)
      throw new Error('Gateway address already in use');

    throw new Error('Test Gateway did not confirm its listener');
  }
  return { release, confirm };
}

/** Use the installed service’s routes and probes and verify that this child owns the listener. */
export async function startTestGateway(settings: GatewaySettings): Promise<RunningGateway>
{
  const command = await prepareGateway(settings);
  const child = spawn(command.binary, command.arguments, command.options);
  const listener = watchListener(child, settings.port);
  try
  {
    const gateway = await observeGateway(child, settings);
    return await listener.confirm(gateway);
  }
  finally
  {
    listener.release();
  }
}
