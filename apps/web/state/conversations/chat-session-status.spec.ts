import { expect, it } from 'vitest';

import { sessionWaitingReason } from './chat-session-status';

const offline = {
  queued: false,
  active: false,
  computer: 'starting',
  selected: true,
  connected: false,
  loading: false,
  historyFailure: false,
} as const;

function checksPriority()
{
  const starting = { ...offline, active: true };
  const queued = { ...starting, queued: true };
  const ready = { ...starting, computer: 'ready' } as const;
  expect(sessionWaitingReason(queued)).toBe('queued');
  expect(sessionWaitingReason(starting)).toBe('starting');
  expect(sessionWaitingReason(ready)).toBe('reconnecting');
}

function checksReconnection()
{
  const loading = { ...offline, loading: true };
  const failed = { ...offline, historyFailure: true };
  const connected = { ...offline, connected: true };
  const noSelection = { ...offline, selected: false };
  expect(sessionWaitingReason(offline)).toBe('reconnecting');
  for (const state of [loading, failed, connected, noSelection])
    expect(sessionWaitingReason(state)).toBe('');
}

it('shows a queued message before startup and startup before reconnection', checksPriority);
it('shows reconnection only for a selected chat with readable history', checksReconnection);
