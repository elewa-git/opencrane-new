/** @file Observe local files and child processes when testing private Memory delivery. */

import { vi } from 'vitest';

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
