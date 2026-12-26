/** @file Check that the private models process forwards Budget requests to a separate loopback socket. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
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

/** Return the method and path that actually arrived at the Budget socket. */
function receive(request, response)
{
  response.end(`${request.method} ${request.url}`);
}

const settings = { resolve };
const hooks = registerHooks(settings);
const listener = createServer(receive);
listener.listen(0, local);
await once(listener, 'listening');
const address = listener.address();
process.env.GATEWAY_MAINTENANCE_PORT = '0';
process.env.BUDGET_SETTLEMENT_PORT = String(address.port);
os.networkInterfaces = interfaces;
syncBuiltinESMExports();
try {
  await import('../secondary-models.ts');
  await setImmediate();
  const options = { method: 'POST' };
  for (const route of ['/settle', '/computer-lost']) {
    const response = await fetch(`http://${container}:${address.port}${route}`, options);
    const text = await response.text();
    assert.equal(text, `POST ${route}`);
  }
} finally {
  hooks.deregister();
  process.emit('SIGTERM');
  listener.closeAllConnections();
  listener.close();
}
