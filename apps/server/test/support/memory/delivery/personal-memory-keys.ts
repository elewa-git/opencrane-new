import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { onTestFinished, vi } from 'vitest';
import * as readiness from '@opencrane/isolation/workloads/package-readiness';

export function personalMemoryKeysFixture() {
  const root = mkdtempSync(join(tmpdir(), 'personal-memory-keys-'));
  const directory = join(root, 'keys');
  mkdirSync(directory, { mode: 0o700 });
  vi.stubEnv('MEMORY_KEY_DIRECTORY', directory);
  function clean() {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
  onTestFinished(clean);
  const read = readiness.personalMemoryReadiness;
  function noChange() {
    return Promise.resolve();
  }
  let observation = noChange;
  async function checked(path?: string) {
    await observation();
    return read(path);
  }
  const readinessCheck = vi.spyOn(readiness, 'personalMemoryReadiness');
  readinessCheck.mockImplementation(checked);
  function makeDirectoryPublic() {
    chmodSync(directory, 0o755);
  }
  function replaceDirectory() {
    renameSync(directory, join(root, 'old-keys'));
    mkdirSync(directory, { mode: 0o700 });
  }
  function observe(next: () => Promise<void>) {
    observation = next;
  }
  return { directory, makeDirectoryPublic, replaceDirectory, observe };
}
