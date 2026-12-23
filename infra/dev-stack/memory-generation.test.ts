import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { memoryGatewayGeneration } from './memory-generation.ts';

async function keepsTheRunningBackendGeneration() {
  const directory = await mkdtemp(`${tmpdir()}/memory-generation-`);
  try {
    const initial = await memoryGatewayGeneration(directory);
    const restarted = await memoryGatewayGeneration(directory);
    assert.equal(restarted, initial);
    const details = await stat(`${directory}/memory-mcp-generation`);
    assert.equal(details.mode & 0o777, 0o600);
    await rm(`${directory}/memory-mcp-generation`);
    const fresh = await memoryGatewayGeneration(directory);
    assert.notEqual(fresh, initial);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('repeated startup keeps the backend generation and a fresh install replaces it',
  keepsTheRunningBackendGeneration);
