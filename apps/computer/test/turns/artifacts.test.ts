import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, symlink, rm, truncate } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { assert, expect, it } from 'vitest';
import { artifactListSchema } from '@opencrane/events/file-events';

const execute = promisify(execFile);
const scanScript = 'apps/computer/src/files/artifacts.py';
const reportName = 'report.txt';
const maximumBytes = 20 * 1024 * 1024;
const limitWithRefusal = 17;
const listingTimeoutMs = 2_000;
const oversized = 'too_large';
const unsafe = 'unsafe_name';
const excess = 'too_many_parts';
type Artifact = ReturnType<typeof artifactListSchema.parse>[number];

/** Read the scanner output only once its file names, sizes and refusal reasons are valid. */
function readEntries(output: string)
{
  return artifactListSchema.parse(JSON.parse(output));
}

function isReport(entry: Artifact)
{
  return 'name' in entry && entry.name === reportName;
}

async function boundsArtifactReads()
{
  const root = await mkdtemp(`${tmpdir()}/artifacts-`);
  async function scan()
  {
    const args = [scanScript, `${root}/workspace`];
    const pending = execute('python3', args);
    assert.isNotNull(pending.child.stdin);
    pending.child.stdin.end();
    const result = await pending;
    return readEntries(result.stdout);
  }
  try {
    await symlink(root, `${root}/workspace`);
    await mkdir(`${root}/artifacts/nested`, { recursive: true });
    await writeFile(`${root}/outside.txt`, 'Outside');
    await writeFile(`${root}/artifacts/nested/${reportName}`, 'A report');
    await symlink(`${root}/outside.txt`, `${root}/artifacts/link.txt`);
    await writeFile(`${root}/artifacts/large.txt`, '');
    await truncate(`${root}/artifacts/large.txt`, maximumBytes + 1);
    const entries = await scan();
    assert.lengthOf(entries, 3);
    const report = entries.find(isReport);
    assert.isDefined(report);
    assert.isTrue(entries.some(isTooLarge));
    assert.isTrue(entries.some(isUnsafe));
    assert.notInclude(JSON.stringify(entries), 'nested');
    const args = [scanScript, `${root}/workspace`, report.id, '0'];
    const read = await execute('python3', args);
    assert.strictEqual(read.stdout, 'A report');
    await writeFile(`${root}/artifacts/nested/${reportName}`, 'Changed');
    const changed = expect(await scan());
    changed.not.toEqual(entries);
    for (let index = 0; index < limitWithRefusal; index++) {
      await writeFile(`${root}/artifacts/item-${index}.txt`, 'Item');
    }
    const limited = await scan();
    assert.isAtMost(limited.length, limitWithRefusal);
    assert.isTrue(limited.some(isTooMany));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
it('bounds artifact files and refuses symlinks without reporting private paths', boundsArtifactReads);

async function listsWithOpenInput(hasFile: boolean)
{
  const root = await mkdtemp(`${tmpdir()}/artifacts-input-`);
  try {
    if (hasFile) {
      await mkdir(`${root}/artifacts`);
      await writeFile(`${root}/artifacts/${reportName}`, 'A report');
    }
    const args = [scanScript, root];
    const pending = execute('python3', args, { timeout: listingTimeoutMs });
    // Keep stdin open, as the workspace executor does after accepting a write.
    assert.isNotNull(pending.child.stdin);
    pending.child.stdin.write('{}\n');
    const result = await pending;
    const entries = readEntries(result.stdout);
    const listing = expect(entries);
    if (hasFile) {
      const report = { name: reportName, size: 8 };
      listing.toEqual([expect.objectContaining(report)]);
    } else {
      listing.toEqual([]);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
it.each([false, true])('lists publication files with executor input open (file: %s)',
  listsWithOpenInput);

function isTooLarge(file: Artifact)
{
  return 'reason' in file && file.reason === oversized;
}

function isUnsafe(file: Artifact)
{
  return 'reason' in file && file.reason === unsafe;
}

function isTooMany(file: Artifact)
{
  return 'reason' in file && file.reason === excess;
}
