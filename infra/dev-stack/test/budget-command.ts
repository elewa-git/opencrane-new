/** @file Run Gateway against a temporary Budget command socket under the caller's writer lease. */

import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { tokenIssuer } from '@opencrane/auth-tokens';
import type { Binding } from '@opencrane/authz/client';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import type { BudgetActor } from '@opencrane/budgets-actor';
import type { DecisionIssuer } from '@opencrane/models-decisions-commands/types';
import { commandRoutes } from '@opencrane/models-gateway-service-commands';
import type { Db } from '@opencrane/projections/db';

import { budgetClient } from '../../../apps/agent-gateway/src/commands/budget.ts';
import { startCommands } from '../../../apps/agent-gateway/src/commands/listener.ts';
import { startPrivateHttp } from '../../../apps/agent-gateway/src/private-http.ts';
import { ensureApprovalCredentials, ensureBudgetCommandCredentials } from '../key-check-certificates.ts';
import { installedCommandRoutes } from '../private-gateway.ts';

const keyEncoding = 'pkcs8';

/** Provision private test identities outside the installation and delete their files after use. */
export async function budgetIdentities(namespace?: string)
{
  const root = join(tmpdir(), 'budget-command-');
  const directory = await mkdtemp(root);

  /** Remove the test signer, client and listener keys even when a test fails early. */
  async function clean()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }

  onTestFinished(clean);
  const privateKeyEncoding = { type: keyEncoding, format: 'pem' } as const;
  const keySettings = { namedCurve: 'P-256' };
  const pair = generateKeyPairSync('ec', keySettings);
  const privateKeyPath = join(directory, 'signer.pem');
  const owner = { mode: 0o600 };
  const pem = pair.privateKey.export(privateKeyEncoding);
  await writeFile(privateKeyPath, pem, owner);
  const issuer = 'https://budget-command.test';
  const signing = { issuer, privateKeyPath };
  const tokens = await tokenIssuer(signing);
  const identity = { jwks: tokens.jwks, issuer };
  const roles = await ensureBudgetCommandCredentials(directory, namespace);
  const writer = join(directory, 'budget-command');
  const publicKeys = join(directory, 'public.json');
  await writeFile(publicKeys, JSON.stringify(identity.jwks), owner);
  const settings = {
    TOKEN_ISSUER: issuer,
    MODEL_JWKS_FILE: publicKeys,
    BUDGET_COMMAND_CA_FILE: join(writer, 'ca.crt'),
    BUDGET_COMMAND_CERT_FILE: join(writer, 'writer.crt'),
    BUDGET_COMMAND_KEY_FILE: join(writer, 'writer.key'),
  };

  /** Test a second installation and an unrelated use of the Gateway role. */
  async function others()
  {
    const foreign = await ensureBudgetCommandCredentials(join(directory, 'budget-command'));
    const approval = await ensureApprovalCredentials(directory);
    return { foreign, approval };
  }
  return { tokens, identity, roles, settings, others };
}

/** Budget commands must never read conversation history or invoke a provider. */
function unexpectedHistory(): never
{
  throw new Error('A spending change cannot depend on a conversation');
}

/** Open the same Gateway command listener used by Server, with only the budget route forwarded. */
export function commandGateway(
  actor: BudgetActor, binding: Binding, issuer: DecisionIssuer, port: number,
  credentials: BudgetCommandCredentials,
)
{
  const identity = { ...issuer, conversationHistory: unexpectedHistory };
  const budget = budgetClient(port, credentials);
  const handlers = { budget };
  const routes = commandRoutes(actor, identity, binding, undefined, handlers);
  return startCommands(routes, 0);
}

/** Exercise only the Gateway transport, without creating a local writer for the process test. */
export function processGateway(
  port: number, credentials: BudgetCommandCredentials, namespace?: string,
)
{
  const send = budgetClient(port, credentials, namespace);
  return startPrivateHttp(0, send);
}

/** Start the installed command route with a real writer bound to its database session. */
export async function installedGateway(
  actor: BudgetActor, binding: Binding, issuer: DecisionIssuer, locked: Db,
)
{
  const identity = { ...issuer, conversationHistory: unexpectedHistory };
  const services = { actor, identity, binding, providers: undefined };
  const routes = installedCommandRoutes(services, locked);
  const gateway = await startCommands(routes, 0);
  const address = new URL(gateway.url);
  return { port: Number(address.port), close: gateway.close };
}
