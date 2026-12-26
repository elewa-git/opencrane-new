import { expect, it, vi } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { decisionAuthorityFence } from '@opencrane/authz/checks/authority';

async function initialReadLimit() {
  const nats = await natsFixture();
  const started = performance.now();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(started);
  const readStart = { kind: 'initial_memory_read' as const, started };
  try {
    const read = await decisionAuthorityFence(nats.store, readStart, [], 'alice', 'assistant');
    clock.mockReturnValue(started + 2_001);
    await expect(read()).resolves.toBe(false);
    clock.mockReturnValue(started + 5_001);
    await expect(read()).rejects.toThrow('Authority snapshot expired');
  } finally {
    clock.mockRestore();
    await nats.close();
  }
}
it('allows initial Memory read checks to finish and still refuses their expiry', initialReadLimit);

async function keepsEarlierLimit(initialRead: boolean) {
  const nats = await natsFixture();
  const started = performance.now();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(started);
  const readStart = { kind: 'initial_memory_read' as const, started };
  const accessStart = initialRead ? readStart : started;
  const callerDeadline = initialRead ? started + 2_000 : Infinity;
  try {
    const check = await decisionAuthorityFence(nats.store, accessStart, [], 'alice', 'assistant',
      undefined, callerDeadline);
    clock.mockReturnValue(started + 2_001);
    await expect(check()).rejects.toThrow('Authority snapshot expired');
  } finally {
    clock.mockRestore();
    await nats.close();
  }
}
it.each([false, true])('keeps the earlier write or caller deadline, initial Memory=%s',
  keepsEarlierLimit);

async function rememberWriteLimit(earlierCaller: boolean) {
  const nats = await natsFixture();
  const started = performance.now();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(started);
  const writeStart = { kind: 'remember_write' as const, started };
  const callerDeadline = earlierCaller ? started + 1_000 : Infinity;
  try {
    const check = await decisionAuthorityFence(nats.store, writeStart, [], 'alice', 'assistant',
      undefined, callerDeadline);
    if (earlierCaller) {
      clock.mockReturnValue(started + 1_001);
      await expect(check()).rejects.toThrow('Authority snapshot expired');
      return;
    }
    clock.mockReturnValue(started + 3_194);
    await expect(check()).resolves.toBe(false);
    clock.mockReturnValue(started + 5_001);
    await expect(check()).rejects.toThrow('Authority snapshot expired');
  } finally {
    clock.mockRestore();
    await nats.close();
  }
}
it.each([false, true])('bounds Remember without renewing its deadline, earlier caller=%s',
  rememberWriteLimit);
