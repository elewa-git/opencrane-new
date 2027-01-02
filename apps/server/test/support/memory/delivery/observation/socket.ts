/** @file Observe socket use by a test Computer with a live Memory connection. */

import { vi } from 'vitest';

/** Record calls without replacing the network implementation. */
function createMockOptions()
{
  return { spy: true };
}
const mockOptions = vi.hoisted(createMockOptions);
vi.mock('node:net', mockOptions);
