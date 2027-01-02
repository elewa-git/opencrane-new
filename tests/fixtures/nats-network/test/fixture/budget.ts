/** @file Issue separate disposable credentials for spending changes and offline restore. */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { nkeys } from '@nats-io/transport-node';

import { budgetWriterRole } from '@opencrane/event-store-nats-identity/budget-role';
import { issueCertificate } from '../certificates.ts';

/** Use one identity for the certificate, NKey file, event prefix and private reply inbox. */
const budgetUser = 'budget';
/** Give stream provisioning and restoration a private credential outside the two writers. */
export const administratorUser = 'administrator';

/** Give each test role a unique TLS client key and NATS user key. Keep only the public NKey here. */
async function credentials(directory: string, role: string)
{
  await issueCertificate(directory, role, '/CN=' + role);
  const user = nkeys.createUser();
  try {
    const file = join(directory, role + '.seed');
    const ownerOnly = { mode: 0o600 };
    await writeFile(file, user.getSeed(), ownerOnly);
    return user.getPublicKey();
  } finally {
    user.clear();
  }
}

/** Validate the silo before creating any files. Never install a wildcard supplied by a caller. */
export function budgetRole(silo: string | undefined)
{
  if (silo === undefined)
    return;
  const configure = budgetWriterRole(silo);

  /** Add two users to the test copy of EVENT_CORE without changing the installed configuration. */
  async function install(directory: string, config: string)
  {
    const writer = await credentials(directory, budgetUser);
    const administrator = await credentials(directory, administratorUser);
    return configure(config, writer, administrator);
  }

  return install;
}
