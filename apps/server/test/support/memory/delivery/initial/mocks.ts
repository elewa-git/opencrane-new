/** @file Keep warning and error logs visible during initial Memory delivery. */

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
