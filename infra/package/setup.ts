import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { open, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { createLogger } from '@opencrane/observability';
import { createBootstrapToken, readBootstrapToken } from '../../apps/server/src/bootstrap-token.ts';
import { checkPublicSettings, type PublicPackageValues } from './public-settings.mjs';

export interface TenantSetupFiles {
  valuesFile: string;
  settingsFile: string;
}

type SetupRefusalReason = 'organisation_missing' | 'settings_file' | 'setup_running';

class SetupRefused extends Error {
  readonly reason: SetupRefusalReason;

  constructor(reason: SetupRefusalReason, message: string, cause: unknown) {
    const options = { cause };
    super(message, options);
    this.reason = reason;
  }
}

function safeSetupError(error: unknown): Record<string, unknown> {
  if (error instanceof SetupRefused) {
    const cause = safeSetupError(error.cause);
    return { type: 'SetupRefused', reason: error.reason, cause };
  }
  // Exclude messages and stacks: file errors and validation errors can contain private values.
  let code: string | undefined;
  if (error instanceof Error && 'code' in error && typeof error.code === 'string' &&
      /^(?:E[A-Z]+|ERR_ASSERTION)$/u.test(error.code)) {
    code = error.code;
  }
  return { type: 'SetupCause', code };
}

const serializers = { err: safeSetupError };
const loggerOptions = { serializers, destination: process.stderr };
const logger = createLogger('customer-setup', loggerOptions);

const settingsSchema = z.record(z.string(), z.string().regex(/^[^\r\n]*$/u));

async function readPrivateSettingsFile(path: string) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  // Refuse links and shared files before reading private sign-in settings.
  const file = await open(path, flags);
  try {
    const details = await file.stat();
    assert(details.isFile() && details.uid === process.getuid?.() &&
      (details.mode & 0o777) === 0o600, 'Sign-in settings must be an owned mode-0600 file');
    return settingsSchema.parse(JSON.parse(await file.readFile('utf8')) as unknown);
  } finally {
    await file.close();
  }
}

async function readPrivateSettings(path: string) {
  try {
    return await readPrivateSettingsFile(path);
  } catch (cause) {
    throw new SetupRefused('settings_file',
      'Sign-in settings must be a readable, owned mode-0600 file', cause);
  }
}

function pinnedSettings(values: PublicPackageValues, original: Record<string, string>) {
  const address = values.exposure?.public;
  assert(address?.enabled === true, 'Choose public-address mode in the prepared values');
  const origin = `https://${address.host}`;
  const settings: Record<string, string> = { ...original, NODE_ENV: 'production', OIDC_COOKIE_SECURE: 'true',
    OIDC_REDIRECT_URI: `${origin}/auth/callback`, OIDC_POST_LOGOUT_REDIRECT_URI: `${origin}/` };
  try {
    checkPublicSettings(values, settings);
  } catch (cause) {
    if (cause instanceof Error &&
        cause.message === 'Public address requires OIDC_EXPECTED_ORG_ID') {
      throw new SetupRefused('organisation_missing',
        'Supply OIDC_EXPECTED_ORG_ID in the private sign-in settings', cause);
    }
    throw cause;
  }
  assert(settings['OIDC_ISSUER_URL']?.startsWith('https://'), 'Use an HTTPS sign-in issuer');
  assert(settings['OIDC_CLIENT_ID']?.trim(), 'Supply the registered sign-in app id');
  assert(settings['PACKAGE_OIDC_CLIENT_SECRET_FILE'], 'Supply the private sign-in credential file');
  return settings;
}

async function readPrevious(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      return undefined;
    }
    throw cause;
  }
}

async function prepareOnce(files: TenantSetupFiles) {
  const values = JSON.parse(await readFile(files.valuesFile, 'utf8')) as PublicPackageValues;
  const original = await readPrivateSettings(files.settingsFile);
  const settings = pinnedSettings(values, original);
  const privateDirectory = dirname(resolve(files.settingsFile));
  const tokenFile = join(privateDirectory, 'bootstrap-token.json');
  settings['BOOTSTRAP_TOKEN_FILE'] = tokenFile;
  const silo = settings['SILO_ID'] ?? 'dev';
  const savedFile = join(privateDirectory, 'tenant-setup.json');
  // Save the checked settings so a rerun cannot silently change the installation's sign-in.
  const expected = { settings, address: values.exposure?.public, silo };
  const previous = await readPrevious(savedFile);
  const claimLink = `https://${values.exposure!.public!.host}/claim`;
  if (previous !== undefined) {
    assert(isDeepStrictEqual(original, settings), 'Customer sign-in settings changed after setup');
    assert(isDeepStrictEqual(previous, expected), 'Customer sign-in settings changed after setup');
    const record = await readBootstrapToken(tokenFile);
    assert(record.silo === silo, 'The owner token belongs to another installation');
    return { claimLink, token: undefined };
  }
  // Create exclusively so an interrupted setup cannot replace an owner credential.
  const token = await createBootstrapToken(tokenFile, silo);
  const settingsText = JSON.stringify(settings);
  const settingsOptions = { mode: 0o600 };
  await writeFile(files.settingsFile, settingsText, settingsOptions);
  const savedText = JSON.stringify(expected);
  const savedOptions = { mode: 0o600, flag: 'wx', flush: true };
  await writeFile(savedFile, savedText, savedOptions);
  return { claimLink, token };
}

async function acquireSetupLock(lockFile: string) {
  // Allow one setup writer. An interrupted process leaves the lock for an operator to inspect.
  try {
    return await open(lockFile, 'wx', 0o600);
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'EEXIST') {
      throw new SetupRefused('setup_running',
        'Setup is already running, or an interrupted setup left a lock; inspect it before retrying',
        cause);
    }
    throw cause;
  }
}

export async function setupTenant(files: TenantSetupFiles) {
  const lockFile = join(dirname(resolve(files.settingsFile)), 'tenant-setup.lock');
  const lock = await acquireSetupLock(lockFile);
  try {
    return await prepareOnce(files);
  } finally {
    await lock.close();
    await rm(lockFile);
  }
}

async function main() {
  assert(process.stdout.isTTY && process.stderr.isTTY,
    'Run setup in a private terminal with output capture disabled');
  const valuesFile = process.argv[2];
  const settingsFile = process.argv[3];
  assert(valuesFile && settingsFile && process.argv.length === 4,
    'Pass the prepared values file and private sign-in settings file');
  const files = { valuesFile, settingsFile };
  const result = await setupTenant(files);
  if (result.token === undefined) {
    process.stdout.write('Customer sign-in is already prepared; credentials are unchanged.\n');
    return;
  }
  process.stdout.write(`First-owner claim link: ${result.claimLink}\n`);
  process.stdout.write('One-time owner token (enter it separately on the claim page):\n');
  process.stdout.write(`${result.token}\n`);
}

function refused(cause: unknown) {
  let reason = 'setup_invalid';
  let message = 'Customer setup refused. Check the prepared values, private terminal, '
    + 'sign-in settings and existing setup files.';
  if (cause instanceof SetupRefused) {
    reason = cause.reason;
    message = `Customer setup refused. ${cause.message}`;
  }
  const fields = { err: cause, reason };
  logger.error(fields, message);
  process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main().catch(refused);
}
