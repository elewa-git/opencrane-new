/** @file Observe the real deployment checks and keep test logs at warning level. */

import { vi } from 'vitest';

/** Limit Memory logs to warnings while retaining the original structured logger. */
async function memoryLogging()
{
  const original = await vi.importActual<typeof import('@opencrane/observability')>(
    '@opencrane/observability',
  );
  const memoryService = 'server-memory';
  /** Keep the configured log level for every other service. */
  function createLogger(name: string, settings?: Parameters<typeof original.createLogger>[1])
  {
    if (name === memoryService) {
      const warningSettings = { ...settings, level: 'warn' };
      return original.createLogger(name, warningSettings);
    }
    return original.createLogger(name, settings);
  }
  return { ...original, createLogger };
}
vi.mock('@opencrane/observability', memoryLogging);

/** Keep the original file API available to tests that inspect key changes. */
async function filesystem()
{
  return { ...await vi.importActual<typeof import('node:fs')>('node:fs') };
}

/** Preserve process behaviour while checking that a tool did not launch a new process. */
async function processes()
{
  return { ...await vi.importActual<typeof import('node:child_process')>('node:child_process') };
}
vi.mock('node:fs', filesystem);
vi.mock('node:child_process', processes);
