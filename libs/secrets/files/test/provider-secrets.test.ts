/** @file Check the private reference format and exclusive publication during concurrent saves. */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { it, vi } from 'vitest';
import { providerReference, providerFilePath, providerReferenceSchema } from '../src/reference.ts';
import { providerSecrets } from '../src/provider-secrets.ts';

/** Allow one test to interrupt publication while retaining the real filesystem operations. */
async function recordedFilesystem()
{
  const filesystem = await vi.importActual<typeof import('node:fs/promises')>(
    'node:fs/promises');
  const recordedWrite = vi.fn(filesystem.writeFile);
  const recorded = { ...filesystem, writeFile: recordedWrite };
  return recorded;
}
vi.mock('node:fs/promises', recordedFilesystem);

/** A repeated write cannot replace the private bytes already stored. */
async function keepsFirstSecretWithoutComparing()
{
  const directory = await mkdtemp(`${tmpdir()}/provider-secret-retry-`);
  const secrets = providerSecrets(directory);
  const reference = `secret:provider-${'a'.repeat(64)}`;
  try {
    await secrets.save(reference, 'fixture-first');
    const saved = await secrets.save(reference, 'fixture-retry');
    assert.equal(saved, undefined);
    assert.equal(await secrets.read(reference), 'fixture-first');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
it('the first exclusive secret write survives a retry with different transient input',
  keepsFirstSecretWithoutComparing);

/** Allow the retry to finish before the original writer has published a complete file. */
async function onlyAcceptsCompleteSecrets()
{
  const directory = await mkdtemp(`${tmpdir()}/provider-secret-publication-`);
  const secrets = providerSecrets(directory);
  const reference = `secret:provider-${'b'.repeat(64)}`;
  const filesystem = await vi.importActual<typeof import('node:fs/promises')>(
    'node:fs/promises');
  const opened = Promise.withResolvers<void>();
  const finishWrite = Promise.withResolvers<void>();
  async function writeInParts(...parameters: Parameters<typeof writeFile>)
  {
    const [filename, , options] = parameters;
    await filesystem.writeFile(filename, '', options);
    opened.resolve();
    await finishWrite.promise;
    await filesystem.writeFile(filename, 'fixture-first', { flag: 'a' });
  }
  const writer = vi.mocked(writeFile);
  writer.mockImplementationOnce(writeInParts);
  const firstSave = secrets.save(reference, 'fixture-first');
  try {
    await opened.promise;
    await secrets.save(reference, 'fixture-retry');
    assert.equal(await secrets.read(reference), 'fixture-retry');
    finishWrite.resolve();
    await firstSave;
    assert.equal(await secrets.read(reference), 'fixture-retry');
  } finally {
    finishWrite.resolve();
    await firstSave;
    writer.mockReset();
    writer.mockImplementation(filesystem.writeFile);
    await rm(directory, { recursive: true, force: true });
  }
}
it('a retry publishes a complete secret while another write is still incomplete',
  onlyAcceptsCompleteSecrets);

/** Keep the historical filename for a provider, a consent grant and a journal entry. */
function referencePath()
{
  const digest = 'ab01'.repeat(16);
  const reference = providerReference(digest);
  assert.equal(reference, `secret:provider-${digest}`);
  assert.equal(providerReferenceSchema.parse(reference), reference);
  const file = providerFilePath('/private', reference);
  assert.equal(file, `/private/${digest}`);
}
it('maps a verified provider reference to the existing private name', referencePath);

/** A valid event reference alone is insufficient to open a private provider file. */
function incorrectReferences()
{
  const prefix = 'secret:provider-';
  const complete = 'a'.repeat(64);
  const samples = [
    'secret:other', complete, prefix, prefix + 'a'.repeat(63), prefix + 'a'.repeat(65),
    prefix + 'A'.repeat(64), prefix + '../' + complete, prefix + complete + '/x',
  ];
  for (const reference of samples)
  {
    assert.equal(providerReferenceSchema.safeParse(reference).success, false);
    /** Fail before a storage directory can be joined to an invalid reference. */
    function invalidPath()
    {
      return providerFilePath('/private', reference);
    }
    assert.throws(invalidPath);
  }
}
it('rejects unrelated and malformed references before constructing a path', incorrectReferences);
