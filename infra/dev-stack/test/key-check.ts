/** @file Give Server and Gateway tests temporary certificates and a private test port. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { createLogger } from '@opencrane/observability';
import { gatewayKeyCheck } from '@opencrane/tools-credentials-verification/client';
import type {
  CheckPersonalKey,
} from '@opencrane/tools-credentials-verification/check.types';
import { keyCheckTls } from '@opencrane/tools-credentials-verification/tls';

import {
  ensureKeyCheckCredentials,
  keyCheckFiles,
} from '../key-check-certificates.ts';
import { startKeyChecks } from '../../../apps/agent-gateway/src/credentials/listener.ts';

/** Keep private files in a fresh installation for each pair of test peers. */
export async function identities()
{
  const prefix = join(tmpdir(), 'personal-key-');
  const directory = await mkdtemp(prefix);

  /** Remove this test's role material when the connection has drained. */
  async function clean()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
  onTestFinished(clean);
  await ensureKeyCheckCredentials(directory);
  const roles = keyCheckFiles(directory);
  const client = await keyCheckTls(roles.server);
  const gateway = await keyCheckTls(roles.gateway);
  return { client, gateway };
}

/** Bind an ephemeral port and stop the listener before removing the role files. */
export async function handoff(verify: CheckPersonalKey)
{
  const roles = await identities();
  const gatewayLogs: string[] = [];

  /** Capture the structured output without exposing any credentials to the test runner. */
  function write(line: string)
  {
    gatewayLogs.push(line);
  }
  const settings = { level: 'warn', destination: { write } };
  const logger = createLogger('gateway-key-test', settings);
  const service = await startKeyChecks(0, roles.gateway, verify, logger);
  onTestFinished(service.close);
  const send = gatewayKeyCheck(service.url, roles.client);
  return { send, service, roles, gatewayLogs };
}
