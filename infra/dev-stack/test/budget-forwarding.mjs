/** @file Verify Budget forwarding, command routing and isolation of the Approver socket. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect, createServer as serveTls } from 'node:tls';
import { ensureKeyCheckCredentials } from '../key-check-certificates.ts';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import { setImmediate } from 'node:timers/promises';

const local = '127.0.0.1';
const container = '127.0.0.2';

/** Stand in for a container interface while keeping the entire check on loopback. */
function interfaces()
{
  return { private: [{ internal: false, family: 'IPv4', address: container }] };
}

/** Stop at the application boundary. The real TCP forwarding code still opens its own listeners. */
function resolve(specifier, context, next)
{
  if (specifier === './private-services.ts' && context.parentURL.endsWith('/secondary-models.ts'))
    return { shortCircuit: true, url: 'data:text/javascript,export{}' };

  return next(specifier, context);
}

/** Return the method and path that actually arrived at the private listener. */
function receive(request, response)
{
  response.end(`${request.method} ${request.url}`);
}

function welcome(socket)
{
  socket.end('verified');
}

const scratch = await mkdtemp(`${os.tmpdir()}/gateway-relay-`);
const keys = await ensureKeyCheckCredentials(scratch);
await rm(scratch, { recursive: true, force: true });
const tls = { ...keys.gateway, requestCert: true, rejectUnauthorized: true };
const endpoint = serveTls(tls, welcome);
endpoint.listen(0, local);
await once(endpoint, 'listening');
const keyAddress = endpoint.address();
process.env.GATEWAY_KEY_CHECK_PORT = String(keyAddress.port);
const settings = { resolve };
const hooks = registerHooks(settings);
const listener = createServer(receive);
listener.listen(0, local);
await once(listener, 'listening');
const address = listener.address();
const commands = createServer(receive);
commands.listen(0, local);
await once(commands, 'listening');
const command = commands.address();
const approver = createServer(receive);
approver.listen(0, local);
await once(approver, 'listening');
const decisions = approver.address();
process.env.GATEWAY_COMMAND_PORT = String(command.port);
process.env.MODEL_DECISION_PORT = String(decisions.port);
process.env.GATEWAY_MAINTENANCE_PORT = '0';
process.env.BUDGET_SETTLEMENT_PORT = String(address.port);
os.networkInterfaces = interfaces;
syncBuiltinESMExports();
try {
  await import('../secondary-models.ts');
  await setImmediate();
  const options = { method: 'POST' };
  /** Require an actual refused socket, not a handler returning an error. */
  async function requirePrivate(port)
  {
    async function reach()
    {
      await fetch(`http://${container}:${port}/`);
    }

    /** Match only the TCP refusal from this simulated container interface. */
    function refused(error)
    {
      const cause = error.cause;
      return cause?.code === 'ECONNREFUSED' && cause.address === container && cause.port === port;
    }

    await assert.rejects(reach, refused);
  }

  await requirePrivate(decisions.port);
  if (process.argv.includes('--forward-gateway-commands')) {
    const response = await fetch(`http://${container}:${command.port}/commands`, options);
    assert.equal(await response.text(), 'POST /commands');
    const peer = { ...keys.server, host: container, port: keyAddress.port, servername: 'agent-gateway' };
    const client = connect(peer);
    const [reply] = await once(client, 'data');
    assert.equal(reply.toString(), 'verified');
    client.destroy();
  } else {
    await requirePrivate(command.port);
    await requirePrivate(keyAddress.port);
  }
  for (const route of ['/settle', '/computer-lost']) {
    const response = await fetch(`http://${container}:${address.port}${route}`, options);
    const text = await response.text();
    assert.equal(text, `POST ${route}`);
  }
} finally {
  endpoint.close();
  hooks.deregister();
  process.emit('SIGTERM');
  for (const server of [listener, commands, approver]) {
    server.closeAllConnections();
    server.close();
  }
}
