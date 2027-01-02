/** @file Prove that an unreviewed binary receives no configuration and never starts. */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { it } from 'vitest';

import type { GatewaySettings } from '@opencrane/models-gateway-runtime/types';

import { startGateway } from '../src/main.ts';

async function refusesUnexpectedBinary()
{
  const directory = await mkdtemp(join(tmpdir(), 'gateway-refusal-'));
  try
  {
    const binary = join(directory, 'candidate');
    await writeFile(binary, 'unreviewed fixture');
    const settings: GatewaySettings = {
      binary,
      configFile: join(directory, 'config.json'),
      usageFile: join(directory, 'usage.jsonl'),
      managedCalls: true,
      port: 3100,
      readinessPort: 3101,
      decisionUrl: 'http://127.0.0.1:3102',
      issuer: 'https://test.invalid',
    };
    await assert.rejects(startGateway(settings), /Gateway digest mismatch/u);
    assert.deepEqual(await readdir(directory), ['candidate']);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}

it('refuses an unreviewed gateway before writing routes', refusesUnexpectedBinary);
