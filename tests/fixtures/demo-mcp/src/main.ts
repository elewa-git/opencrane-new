/** @file Start and stop the demo listener using the operator’s local settings. */

import { readFileSync } from 'node:fs';
import { z } from 'zod';

import { demoAccountsSchema } from './credential-tools.ts';
import { DemoFailure, type DemoCredentials, type DemoTls } from './demo.types.ts';
import { createDemoServer } from './server.ts';

const defaultPort = 18_445;
const firstUnprivilegedPort = 1_024;
const lastPort = 65_535;
const portSchema = z.coerce.number().int().min(firstUnprivilegedPort).max(lastPort);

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
  const port = portSchema.parse(process.env['PORT'] ?? defaultPort);
  const https = readTls();
  const credentials = readCredentials();
  const server = createDemoServer(https, credentials);
  const host = https ? '0.0.0.0' : '127.0.0.1';
  await server.listen({ host, port });
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);

  /** Release the listener on either termination signal. */
  function stop()
  {
    void server.close().catch(stopFailed);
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
