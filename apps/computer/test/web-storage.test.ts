import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { z } from 'zod';

const exec = promisify(execFile);
const pageSchema = z.object({ result: z.object({ status: z.literal(200), bytes: z.string() }) });
async function limitedVolume(mode: string) {
  const args = ['run', '--rm', '--network', 'none', '--user', '1000:1000',
    '--tmpfs', '/exchange:size=8m,uid=1000,gid=1000',
    '--volume', `${process.cwd()}:/repo:ro`, '--workdir', '/repo', '--entrypoint', 'nice',
    'node:22.23.1-bookworm-slim', '-n', '10', 'node', '--experimental-strip-types',
    'apps/computer/test/support/web/web-storage.ts', mode];
  const result = await exec('docker', args, { timeout: 15_000, maxBuffer: 24 * 1024 * 1024 });
  const value: unknown = JSON.parse(result.stdout);
  return value;
}
async function boundsStoredReplies() {
  const value = await limitedVolume('consecutive');
  const result = z.object({ first: pageSchema, second: z.object({ reason: z.string(),
    error: z.string() }), total: z.number(), recovered: pageSchema }).parse(value);
  expect(result.first.result.bytes).toHaveLength(5_592_408);
  expect(result.second.reason).toBe('storage_full');
  expect(result.second.error).toContain('storage');
  expect(result.total).toBeLessThanOrEqual(7 * 1024 * 1024);
  expect(result.recovered.result.bytes).toHaveLength(5_592_408);
}
it('bounds consecutive maximum replies inside the 8 MiB volume and recovers', boundsStoredReplies);

async function cleansFailedWrite() {
  const value = await limitedVolume('full');
  const result = z.object({ refused: z.object({ reason: z.string(), error: z.string() }),
    files: z.array(z.string()), recovered: pageSchema }).parse(value);
  expect(result.refused.reason).toBe('storage_failed');
  expect(result.refused.error).toContain('storage');
  for (const name of result.files) {
    expect(name).not.toContain('.tmp');
  }
  expect(result.recovered.result.bytes).toHaveLength(5_592_408);
}
it('removes a partial write and reports storage exhaustion before recovering', cleansFailedWrite);

async function boundsConcurrentReplies() {
  const value = await limitedVolume('parallel');
  const refusalSchema = z.object({ reason: z.literal('storage_full'), error: z.string() });
  const replySchema = z.object({ response: z.union([pageSchema, refusalSchema]) });
  const resultSchema = z.object({ replies: z.array(replySchema), total: z.number() });
  const result = resultSchema.parse(value);
  expect(result.replies).toHaveLength(4);
  let successes = 0;
  let refusals = 0;
  for (const reply of result.replies) {
    if ('result' in reply.response) {
      expect(reply.response.result.bytes).toHaveLength(5_592_408);
      successes++;
    } else {
      expect(reply.response.error).toContain('storage');
      refusals++;
    }
  }
  expect(successes).toBe(1);
  expect(refusals).toBe(3);
  expect(result.total).toBeLessThanOrEqual(7 * 1024 * 1024);
}
it('keeps four concurrent maximum replies within the shared volume limit', boundsConcurrentReplies);
