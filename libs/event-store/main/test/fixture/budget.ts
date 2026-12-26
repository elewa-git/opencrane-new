/** @file Permit a disposable Budget process to append only to its own silo's event subject. */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { nkeys } from '@nats-io/transport-node';

import { budgetWriterRole } from '../../src/budget-role.ts';
import { issueCertificate } from '../certificates.ts';

/** Use one identity for the certificate, NKey file, event prefix and private reply inbox. */
const budgetUser = 'budget';

/** Give the test writer a unique TLS client key and NATS user key. Keep only the public NKey here. */
async function budgetCredentials(directory: string)
{
  await issueCertificate(directory, budgetUser, '/CN=' + budgetUser);
  const user = nkeys.createUser();
  try {
    const file = join(directory, budgetUser + '.seed');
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

  /** Add one user to the test copy of EVENT_CORE without changing the installed configuration. */
  async function install(directory: string, config: string)
  {
    const nkey = await budgetCredentials(directory);
    return configure(config, nkey);
  }

  return install;
}
