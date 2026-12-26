/** @file Run Gateway against a temporary Budget command socket under the caller's writer lease. */

import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

import { tokenIssuer } from '@opencrane/auth/tokens';
import type { Binding } from '@opencrane/authz/client';
import type { BudgetCommandCredentials } from '@opencrane/budgets-commands/transport.types';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { DecisionIssuer } from '@opencrane/models/decision-operations.types';

import { budgetClient } from '../../../apps/agent-gateway/src/commands/budget.ts';
import { startCommands } from '../../../apps/agent-gateway/src/commands/listener.ts';
import { ensureApprovalCredentials, ensureBudgetCommandCredentials } from '../key-check-certificates.ts';

const keyEncoding = 'pkcs8';

/** Provision private test identities outside the installation and delete their files after use. */
export async function budgetIdentities()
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
  const settings = { issuer, privateKeyPath };
  const tokens = await tokenIssuer(settings);
  const identity = { jwks: tokens.jwks, issuer };
  const roles = await ensureBudgetCommandCredentials(directory);

  /** Test a second installation and an unrelated use of the Gateway role. */
  async function others()
  {
    const foreign = await ensureBudgetCommandCredentials(join(directory, 'budget-command'));
    const approval = await ensureApprovalCredentials(directory);
    return { foreign, approval };
  }
  return { tokens, identity, roles, others };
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
  const settings = {
    actor, binding, identity, budget, providers: undefined, childStart: undefined,
  };
  return startCommands(settings, 0);
}
