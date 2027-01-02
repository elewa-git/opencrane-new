/** @file Start and stop the demo listener using the operator’s local settings. */

import { readFileSync } from 'node:fs';
import { z } from 'zod';

import { demoAccountsSchema } from './credential-tools.ts';
import { DemoFailure, type DemoCredentials, type DemoTls } from './demo.types.ts';
import { createDemoServer } from './server.ts';

const loopbackAddress = '127.0.0.1';
const tlsAddress = '0.0.0.0';
const automaticPort = 0;
const defaultPort = 18_445;
const firstUnprivilegedPort = 1_024;
const lastPort = 65_535;
const portNumber = z.coerce.number();
const integer = z.int();
const unprivilegedPort = integer.min(firstUnprivilegedPort);
const portSchema = unprivilegedPort.max(lastPort);

/** Let a local child request a free port only when it can report the bound address. */
function listenerPort(https: DemoTls | undefined)
{
  const requested = process.env['PORT'];
  if (requested === String(automaticPort) && !https && process.send)
    return automaticPort;
  const configured = portNumber.parse(requested ?? defaultPort);
  return portSchema.parse(configured);
}

/** Require both files before allowing the demo to listen beyond the local machine. */
function readTls(): DemoTls | undefined
{
  const certPath = process.env['TLS_CERT_PATH'];
  const keyPath = process.env['TLS_KEY_PATH'];
  if (certPath === undefined && keyPath === undefined)
    return;
  if (!certPath || !keyPath)
    throw new Error(DemoFailure.TlsPaths);
  return { cert: readFileSync(certPath), key: readFileSync(keyPath) };
}

/** Check the private account file before enabling any credential checks. */
function readCredentials(): DemoCredentials | undefined
{
  const path = process.env['DEMO_ACCOUNTS_FILE'];
  if (!path)
    return;
  const contents = readFileSync(path, 'utf8');
  const accounts = demoAccountsSchema.parse(JSON.parse(contents));
  return { accounts };
}

try
{
  const https = readTls();
  const port = listenerPort(https);
  const credentials = readCredentials();
  const server = createDemoServer(https, credentials);
  const host = https ? tlsAddress : loopbackAddress;
  const address = await server.listen({ host, port });
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  if (port === automaticPort && process.send) {
    const bound = new URL(address);
    const assigned = portNumber.parse(bound.port);
    const message = { port: portSchema.parse(assigned) };
    process.send(message);
  }

  /** Release the listener on either termination signal. */
  function stop()
  {
    const closed = server.close();
    void closed.catch(stopFailed);
  }

  /** Signal a shutdown failure without logging private settings. */
  function stopFailed()
  {
    process.stderr.write('Demo server shutdown failed.\n');
    process.exitCode = 1;
  }
}
catch
{
  process.stderr.write('Demo server startup failed.\n');
  process.exitCode = 1;
}
