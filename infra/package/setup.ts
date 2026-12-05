import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { open, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { createBootstrapToken, readBootstrapToken } from '../../apps/server/src/bootstrap-token.ts';
import { checkPublicSettings, type PublicPackageValues } from './public-settings.mjs';

export interface TenantSetupFiles {
  valuesFile: string;
  settingsFile: string;
}

const settingsSchema = z.record(z.string(), z.string().regex(/^[^\r\n]*$/u));

async function readPrivateSettings(path: string) {
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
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

function pinnedSettings(values: PublicPackageValues, original: Record<string, string>) {
  const address = values.exposure?.public;
  assert(address?.enabled === true, 'Choose public-address mode in the prepared values');
  const origin = `https://${address.host}`;
  const settings: Record<string, string> = { ...original, NODE_ENV: 'production', OIDC_COOKIE_SECURE: 'true',
    OIDC_REDIRECT_URI: `${origin}/auth/callback`, OIDC_POST_LOGOUT_REDIRECT_URI: `${origin}/` };
  checkPublicSettings(values, settings);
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
  await writeFile(files.settingsFile, JSON.stringify(settings), { mode: 0o600 });
  await writeFile(savedFile, JSON.stringify(expected), { mode: 0o600, flag: 'wx', flush: true });
  return { claimLink, token };
}

export async function setupTenant(files: TenantSetupFiles) {
  const lockFile = join(dirname(resolve(files.settingsFile)), 'tenant-setup.lock');
  const lock = await open(lockFile, 'wx', 0o600);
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
  const result = await setupTenant({ valuesFile, settingsFile });
  if (result.token === undefined) {
    process.stdout.write('Customer sign-in is already prepared; credentials are unchanged.\n');
    return;
  }
  process.stdout.write(`First-owner claim link: ${result.claimLink}\n`);
  process.stdout.write('One-time owner token (enter it separately on the claim page):\n');
  process.stdout.write(`${result.token}\n`);
}

function refused() {
  process.stderr.write('Customer setup refused. Check the prepared values, private terminal, '
    + 'sign-in settings and existing setup files.\n');
  process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main().catch(refused);
}
