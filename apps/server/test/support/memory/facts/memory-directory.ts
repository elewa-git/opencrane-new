import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import type { fixture } from '@opencrane/models-runtime-fixture';

type Setup = Awaited<ReturnType<typeof fixture>>;

export function memoryFixtureDirectory(setup: Setup) {
  return join(dirname(setup.options.configFile), 'memory-keys');
}

export function memoryFixtureKeys(setup: Setup) {
  const directory = memoryFixtureDirectory(setup);
  // Keep keys apart from gateway configuration, as the running service does.
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return memoryKeys(directory);
}
