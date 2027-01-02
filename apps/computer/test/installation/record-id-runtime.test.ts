/** @file Check the Computer's record identifiers using only the files installed in the image. */
import { strictEqual } from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile }
  from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { it } from 'vitest';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const execute = promisify(execFile);

async function copyPackagedEvents(directory: string)
{
  const dockerfile = await readFile(join(root, 'apps/computer/Dockerfile'), 'utf8');
  const copyPattern = /^COPY --from=project (libs\/events\/\S+|LICENSE) (\/app\/libs\/events\S+)$/gmu;
  for (const match of dockerfile.matchAll(copyPattern))
  {
    const source = match[1]!;
    const destination = join(directory, match[2]!.slice('/app/'.length));
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, source), destination);
  }
  const linkPattern = /ln -s (\S+) \/app\/node_modules\/@opencrane\/(events\S*)/gu;
  for (const match of dockerfile.matchAll(linkPattern))
  {
    const destination = join(directory, 'node_modules/@opencrane', match[2]!);
    await symlink(match[1]!, destination);
  }
}

async function prepareRuntime(directory: string)
{
  await mkdir(join(directory, 'node_modules/@opencrane'), { recursive: true });
  await copyPackagedEvents(directory);
  const zod = await realpath(join(root, 'node_modules/zod'));
  await symlink(zod, join(directory, 'node_modules/zod'));
  await mkdir(join(directory, 'src/files'), { recursive: true });
  await copyFile(join(root, 'apps/computer/src/files/file-rules.ts'),
    join(directory, 'src/files/file-rules.ts'));
  await writeFile(join(directory, 'package.json'), '{"type":"module"}');
}

async function checksPackagedRecordIds()
{
  const directory = await mkdtemp(join(tmpdir(), 'computer-record-id-'));
  const code = `
    import assert from 'node:assert/strict';
    import { AssistantKind } from '@opencrane/events-agents/kinds';
    import { sha256Hex } from '@opencrane/events-digest';
    import { FileFrame, FileDeliveryOutcome } from '@opencrane/events-files/delivery';
    import { memoryTextSchema } from '@opencrane/events-memory-text';
    assert.equal(AssistantKind.Personal, 'personal');
    assert.equal(memoryTextSchema.parse('Hello'), 'Hello');
    assert.equal(memoryTextSchema.safeParse('bad' + String.fromCharCode(0)).success, false);
    assert.equal(FileFrame.Begin, 'file_begin');
    assert.equal(FileDeliveryOutcome.KeptExisting, 'kept_existing');
    assert.equal(sha256Hex('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    import { isSafeId } from './src/files/file-rules.ts';
    assert.equal(isSafeId('record-1'), true);
    assert.equal(isSafeId('../record'), false);
    assert.equal(isSafeId('é'), false);
    console.log('PASS packaged record IDs');
  `;
  try {
    await prepareRuntime(directory);
    const packages = join(directory, 'node_modules/@opencrane');
    const digest = await realpath(join(packages, 'events-digest/LICENSE'));
    const fields = await realpath(join(packages, 'events-fields/LICENSE'));
    const peerLicence = join(dirname(digest), '../events-fields/LICENSE');
    strictEqual(fields, peerLicence);
    const textLicence = await realpath(join(packages, 'events-memory-text/LICENSE'));
    strictEqual(textLicence, join(dirname(digest), '../events-memory-text/LICENSE'));
    const result = await execute(process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', code], { cwd: directory });
    strictEqual(result.stdout.trim(), 'PASS packaged record IDs');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

it('checks upload IDs and digests using only event modules included in the computer image',
  checksPackagedRecordIds);
