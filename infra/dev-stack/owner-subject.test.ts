import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { readDevelopmentOwnerSubject } from './config.ts';

/** Keep the configured owner first even when another identity has a valid subject. */
async function _checkOwnerSubject(): Promise<void>
{
  const folder = await mkdtemp(`${tmpdir()}/owner-subject-`);
  const file = `${folder}/zitadel.json`;
  try
  {
    const owner = { subject: 'fixture-owner' };
    const member = { subject: 'fixture-member' };
    const valid = { extraIdentities: [owner, member] };
    await writeFile(file, JSON.stringify(valid));
    assert.equal(await readDevelopmentOwnerSubject(file), owner.subject);

    const invalid = [[], [{ subject: 1 }, member], [{ subject: '' }], [{ name: 'fixture' }]];
    for (const extraIdentities of invalid)
    {
      await writeFile(file, JSON.stringify({ extraIdentities }));
      await assert.rejects(readDevelopmentOwnerSubject(file), /Development owner is missing/u);
    }
  }
  finally
  {
    await rm(folder, { recursive: true, force: true });
  }
}

test('the development owner needs a valid subject in the first identity', _checkOwnerSubject);
