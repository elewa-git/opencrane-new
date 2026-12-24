/** @file Render Account with a predictable member and a socket that never connects. */

import { assert, vi } from 'vitest';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';
import type { SocketLike } from '../../../state/connection/websocket.types';

/** Match the browser routes independently of the account and session stores. */
export const AccountEndpoint = {
  /** Return the profile, membership and assigned assistant. */
  Profile: '/api/account',
  /** Check whether a restored tab can still read private details. */
  Session: '/auth/me',
} as const;

/** Serve a role that can see member and organisation details. */
const administrator = 'admin';

/** Show both local and imported memberships for the signed-in administrator. */
export const exampleAccount: AccountResponse = {
  name: 'Alex',
  email: 'alex@example.test',
  provider: 'Zitadel',
  role: administrator,
  groups: [
    { name: 'Design', membershipSource: 'local' },
    { name: 'Research', membershipSource: 'identity_provider' },
  ],
  assistant: 'assigned',
  next: null,
};

/** Allow the page to subscribe without opening a live connection. */
export function idleAccountSocket(): SocketLike
{
  return {
    readyState: 0, onopen: null, onclose: null, onmessage: null,
    onerror: null, send: vi.fn(), close: vi.fn(),
  };
}

/** Wait for a pending reply to appear before checking private account details. */
export function waitForAccountText(element: HTMLElement, text: string)
{
  function visible()
  {
    assert.include(element.textContent, text);
  }
  return vi.waitFor(visible);
}
