/** @file Check that incomplete backend requests and unresponsive gateways release their resources. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import { app, close, restartMemoryGateway, route, setup } from './support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { it, vi } from 'vitest';
import { MemoryTime } from './memory/mcp/examples.ts';

async function incomingRequest(server: typeof app.server): Promise<void>
{
  await once(server, 'request');
}

async function gatewayExit(child: NonNullable<ReturnType<typeof setup.gatewayChild>>): Promise<void>
{
  await once(child, 'exit');
}

async function closesIncompleteBackendRequest()
{
  const address = app.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing memory backend address');
  }
  const incoming = incomingRequest(app.server);
  const options = { host: '127.0.0.1', port: address.port, path: route, method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '16384' } };
  const pending = request(options);
  function ignoreClosedSocket()
  {
    // Expect the fixture to disconnect this unfinished request during cleanup.
  }
  pending.on('error', ignoreClosedSocket);
  pending.flushHeaders();
  await incoming;
  const closing = close();
  function closed()
  {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    assert.equal(await Promise.race([completed, expired]), 'closed');
  } finally {
    pending.destroy();
    await closing;
  }
}

it('closes an unfinished backend request before removing its service fixtures',
  closesIncompleteBackendRequest);

async function closesLateBackendRequest()
{
  const backend = app;
  const address = backend.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing backend address');
  }
  const port = address.port;
  const originalClose = backend.close.bind(backend);
  let pending: ReturnType<typeof request> | undefined;
  async function closeWithLateConnection()
  {
    if (backend.server.listening) {
      const incoming = incomingRequest(backend.server);
      const options = { host: '127.0.0.1', port, path: route, method: 'POST', agent: false,
        headers: { 'content-type': 'application/json', 'content-length': '16384' } };
      pending = request(options);
      function disconnected()
      {
        // Expect cleanup to end this incomplete request.
      }
      pending.on('error', disconnected);
      pending.flushHeaders();
      await incoming;
    }
    return originalClose();
  }
  const promiseClose: { close(): Promise<undefined> } = backend;
  const closingBackend = vi.spyOn(promiseClose, 'close');
  closingBackend.mockImplementationOnce(closeWithLateConnection);
  const closing = close();
  function closed()
  {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    assert.equal(await Promise.race([completed, expired]), 'closed');
  } finally {
    pending?.destroy();
    await closing;
    closingBackend.mockRestore();
  }
}

it('stops accepting backend connections before disconnecting clients', closesLateBackendRequest);

async function closesPausedGateway()
{
  const child = setup.gatewayChild();
  if (!child) {
    throw new Error('Missing memory fixture gateway');
  }
  // Reproduce a gateway that cannot finish graceful shutdown before the hook deadline.
  assert.equal(child.kill('SIGSTOP'), true);
  const closing = close();
  function closed()
  {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    assert.equal(await Promise.race([completed, expired]), 'closed');
    assert.equal(child.signalCode, 'SIGKILL');
  } finally {
    child.kill('SIGKILL');
    await closing;
  }
}

it('removes service fixtures when the gateway cannot finish graceful shutdown', closesPausedGateway);

async function replacesPausedGateway()
{
  const child = setup.gatewayChild();
  if (!child) {
    throw new Error('Missing memory fixture gateway');
  }
  assert.equal(child.kill('SIGSTOP'), true);
  const exited = gatewayExit(child);
  const restarting = restartMemoryGateway();
  function stopped()
  {
    return 'stopped';
  }
  const completed = exited.then(stopped);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    // Bound shutdown separately because starting a new process needs its own readiness wait.
    assert.equal(await Promise.race([completed, expired]), 'stopped');
    assert.equal(child.signalCode, 'SIGKILL');
    await restarting;
    assert.equal(setup.gatewayHealthy(), true);
  } finally {
    child.kill('SIGKILL');
    await restarting;
  }
}

it('replaces a fixture gateway that cannot finish graceful shutdown', replacesPausedGateway);

async function replacesGatewayWithSlowStartup()
{
  const originalRestart = setup.restart.bind(setup);
  async function restart(signal?: NodeJS.Signals)
  {
    await originalRestart(signal);
    // Keep startup slower than the shutdown check, without delaying the old child's exit.
    await pause(MemoryTime.SlowReadMs);
  }
  const restarts = vi.spyOn(setup, 'restart');
  restarts.mockImplementation(restart);
  try {
    await replacesPausedGateway();
  } finally {
    restarts.mockRestore();
  }
}

it('waits for replacement startup after checking the paused gateway has exited',
  replacesGatewayWithSlowStartup);
