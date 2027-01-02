/** @file Require a disposable silo and pre-issued writer credentials for the command process. */

import { readFile } from 'node:fs/promises';
import { basename, isAbsolute, normalize } from 'node:path';

import { verificationKeys } from '@opencrane/auth-workloads/public-keys';
import { permissions } from '@opencrane/authz-settings';
import {
  BudgetCommandIdentity, budgetCommandHost, budgetCommandTls,
} from '@opencrane/budgets-commands/transport';

const maximumPort = 65_535;
const postgresProtocols = new Set(['postgres:', 'postgresql:']);
const issuerProtocol = 'https:';
const tlsPrefix = 'tls://';
const budgetInbox = '_INBOX.budget';
const budgetFiles = {
  ca: 'ca.crt',
  cert: 'budget.crt',
  key: 'budget.key',
  seed: 'budget.seed',
} as const;
const invalid = 'Budget command settings refused';

/** Require an explicit value and never include credentials in configuration errors. */
function setting(env: NodeJS.ProcessEnv, name: string)
{
  const value = env[name];
  if (!value || value.trim() !== value)
    throw new Error(invalid);
  return value;
}

/** Require the caller to supply absolute paths to the mounted files. */
function file(env: NodeJS.ProcessEnv, name: string)
{
  const path = setting(env, name);
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error(invalid);
  return path;
}

/** Require the local event log's dedicated writer identity for this silo's budget stream. */
function localLog(env: NodeJS.ProcessEnv)
{
  const server = setting(env, 'NATS_URL');
  const address = new URL(tlsPrefix + server);
  const ca = file(env, 'NATS_CA_FILE');
  const cert = file(env, 'NATS_CERT_FILE');
  const key = file(env, 'NATS_KEY_FILE');
  const seed = file(env, 'NATS_NKEY_SEED_FILE');
  if (address.hostname !== budgetCommandHost || !address.port || server !== address.host ||
      basename(ca) !== budgetFiles.ca || basename(cert) !== budgetFiles.cert ||
      basename(key) !== budgetFiles.key || basename(seed) !== budgetFiles.seed ||
      env['NATS_INBOX_PREFIX'] !== budgetInbox)
    throw new Error(invalid);
  return {
    NATS_URL: server, NATS_CA_FILE: ca, NATS_CERT_FILE: cert, NATS_KEY_FILE: key,
    NATS_NKEY_SEED_FILE: seed, NATS_INBOX_PREFIX: budgetInbox,
  };
}

/** Keep the command-only process off packaged databases and out of the signing service. */
export function commandSettings(env: NodeJS.ProcessEnv)
{
  const binding = permissions(env, setting);
  const address = new URL(setting(env, 'DATABASE_URL'));
  const issuer = setting(env, 'TOKEN_ISSUER');
  const signer = new URL(issuer);
  const requested = setting(env, 'BUDGET_COMMAND_PORT');
  const port = Number(requested);
  if (env['TOKEN_SIGNING_KEY_FILE'] !== undefined || signer.protocol !== issuerProtocol ||
      signer.username || signer.password || signer.search || signer.hash ||
      !/^[1-9]\d*$/u.test(requested) || port > maximumPort)
    throw new Error(invalid);
  const service = new URL(binding.apiUrl);
  if (!postgresProtocols.has(address.protocol) || address.hostname !== budgetCommandHost ||
      !address.port || address.search || address.hash || service.hostname !== budgetCommandHost)
    throw new Error(invalid);
  const paths = {
    ca: file(env, 'BUDGET_COMMAND_CA_FILE'),
    cert: file(env, 'BUDGET_COMMAND_CERT_FILE'),
    key: file(env, 'BUDGET_COMMAND_KEY_FILE'),
    verification: file(env, 'MODEL_JWKS_FILE'),
  };
  const nats = localLog(env);
  return { port, paths, nats, binding, database: address.href, issuer };
}

/** Refuse wrong TLS roles and private signing fields before the writer can hold a lease. */
export async function commandCredentials(settings: ReturnType<typeof commandSettings>)
{
  const { paths, issuer } = settings;
  const ca = await readFile(paths.ca);
  const cert = await readFile(paths.cert);
  const key = await readFile(paths.key);
  const credentials = { ca, cert, key };
  budgetCommandTls(credentials, BudgetCommandIdentity.Writer);
  const text = await readFile(paths.verification, 'utf8');
  const jwks = verificationKeys.parse(JSON.parse(text));
  return { credentials, identity: { issuer, jwks } };
}
