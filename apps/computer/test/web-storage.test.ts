import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { z } from 'zod';

const exec = promisify(execFile);
const pageSchema = z.object({ result: z.object({ status: z.literal(200), bytes: z.string() }) });
async function limitedVolume(mode: string) {
  const args = ['run', '--rm', '--network', 'none', '--tmpfs', '/exchange:size=8m',
    '--volume', `${process.cwd()}:/repo:ro`, '--workdir', '/repo', '--entrypoint', 'nice',
    'node:22.23.1-bookworm-slim', '-n', '10', 'node', '--experimental-strip-types',
    'apps/computer/test/support/web-storage.ts', mode];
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
