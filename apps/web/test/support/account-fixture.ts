import { vi } from 'vitest';
import type { AccountResponse } from '@opencrane/protocol';
import type { SocketLike } from '../../src/app/core/socket-factory';

export const exampleAccount: AccountResponse = {
  name: 'Alex',
  email: 'alex@example.test',
  provider: 'Zitadel',
  role: 'admin',
  groups: [
    { name: 'Design', membershipSource: 'local' },
    { name: 'Research', membershipSource: 'identity_provider' },
  ],
  assistant: 'assigned',
  next: null,
};

export function idleAccountSocket(): SocketLike {
  return {
    readyState: 0, onopen: null, onclose: null, onmessage: null,
    onerror: null, send: vi.fn(), close: vi.fn(),
  };
}
