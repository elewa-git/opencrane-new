import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assert, it } from 'vitest';
import { z } from 'zod';

import { StorageWorkload } from '../support/web/storage-examples.ts';

const exec = promisify(execFile);
const storedByteLimit = 7 * 1024 * 1024;
const maximumPageCharacters = 5_592_408;
const storageFull = 'storage_full';
const writeFailed = 'storage_failed';
const maximumOutputBytes = 24 * 1024 * 1024;
const helperTimeoutMs = 15_000;
const pageSchema = z.object({ result: z.object({ status: z.literal(200), bytes: z.string() }) });
const refusalSchema = z.object({ reason: z.literal(storageFull), error: z.string() });
const sequentialResult = z.object({
  first: pageSchema,
  second: refusalSchema,
  total: z.number(),
  recovered: pageSchema,
});
const failedWriteResult = z.object({
  refused: z.object({ reason: z.literal(writeFailed), error: z.string() }),
  files: z.array(z.string()),
  recovered: pageSchema,
});
const replySchema = z.object({ response: z.union([pageSchema, refusalSchema]) });
const parallelResult = z.object({ replies: z.array(replySchema), total: z.number() });

async function limitedVolume<Report>(
  workload: typeof StorageWorkload[keyof typeof StorageWorkload], schema: z.ZodType<Report>,
): Promise<Report>
{
  const args = ['run', '--rm', '--network', 'none', '--user', '1000:1000',
    '--tmpfs', '/exchange:size=8m,uid=1000,gid=1000',
    '--volume', `${process.cwd()}:/repo:ro`, '--workdir', '/repo', '--entrypoint', 'nice',
    'node:22.23.1-bookworm-slim', '-n', '10', 'node', '--experimental-strip-types',
    'apps/computer/test/support/web/web-storage.ts', workload];
  const limits = { timeout: helperTimeoutMs, maxBuffer: maximumOutputBytes };
  const result = await exec('docker', args, limits);
  return schema.parse(JSON.parse(result.stdout));
}

async function boundsStoredReplies()
{
  const result = await limitedVolume(StorageWorkload.Consecutive, sequentialResult);
  assert.lengthOf(result.first.result.bytes, maximumPageCharacters);
  assert.strictEqual(result.second.reason, storageFull);
  assert.include(result.second.error, 'storage');
  assert.isAtMost(result.total, storedByteLimit);
  assert.lengthOf(result.recovered.result.bytes, maximumPageCharacters);
}
it('bounds consecutive maximum replies inside the 8 MiB volume and recovers', boundsStoredReplies);

async function cleansFailedWrite()
{
  const result = await limitedVolume(StorageWorkload.Full, failedWriteResult);
  assert.strictEqual(result.refused.reason, writeFailed);
  assert.include(result.refused.error, 'storage');
  for (const name of result.files) {
    assert.notInclude(name, '.tmp');
  }
  assert.lengthOf(result.recovered.result.bytes, maximumPageCharacters);
}
it('removes a partial write and reports storage exhaustion before recovering', cleansFailedWrite);

async function boundsConcurrentReplies()
{
  const result = await limitedVolume(StorageWorkload.Parallel, parallelResult);
  assert.lengthOf(result.replies, 4);
  let successes = 0;
  let refusals = 0;
  for (const reply of result.replies) {
    if ('result' in reply.response) {
      assert.lengthOf(reply.response.result.bytes, maximumPageCharacters);
      successes++;
    } else {
      assert.include(reply.response.error, 'storage');
      refusals++;
    }
  }
  assert.strictEqual(successes, 1);
  assert.strictEqual(refusals, 3);
  assert.isAtMost(result.total, storedByteLimit);
}
it('keeps four concurrent maximum replies within the shared volume limit', boundsConcurrentReplies);
