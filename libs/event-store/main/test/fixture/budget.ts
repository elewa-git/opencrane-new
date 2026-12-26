/** @file Permit a disposable Budget process to append only to its own silo's event subject. */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { nkeys } from '@nats-io/transport-node';

import { recordIdSchema } from '@opencrane/events-fields/ids';

import { wireSubject } from '../../src/contract.ts';
import { issueCertificate } from '../certificates.ts';

/** Use one identity for the certificate, NKey file, event prefix and private reply inbox. */
const budgetUser = 'budget';
const inbox = '_INBOX.' + budgetUser + '.>';
const commands = '      {\n        nkey: $NATS_COMMAND_NKEY';
const readServices = [
  '$JS.API.INFO',
  '$JS.API.STREAM.INFO.EVENTS',
  '$JS.API.STREAM.MSG.GET.EVENTS',
];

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
  const id = recordIdSchema.parse(silo);
  const subject = wireSubject(budgetUser + '-' + id);

  /** Add one user to the test copy of EVENT_CORE without changing the installed configuration. */
  async function install(directory: string, config: string)
  {
    const position = config.indexOf(commands);
    if (position < 0 || position !== config.lastIndexOf(commands))
      throw new Error('Expected one command identity in the test configuration');
    const nkey = await budgetCredentials(directory);
    const permissions = { publish: [subject, ...readServices], subscribe: [inbox] };
    const user = { nkey, permissions };
    const entry = '      ' + JSON.stringify(user) + ',\n';
    return config.slice(0, position) + entry + config.slice(position);
  }

  return install;
}
