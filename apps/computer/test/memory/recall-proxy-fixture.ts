/** @file Exercise the Computer proxy with a per-test control socket and real catalogue expiry. */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { vi } from 'vitest';
import { proxy } from '../../src/gateway/proxy.ts';
import { proxyControl, proxyGrants } from '../../src/gateway/proxy-control.ts';
import * as proxyModule from '../../src/gateway/mcp-proxy.ts';

const returned = 'return';

/** Keep the real catalogue and expiry checks when exercising private Memory tools. */
export async function recallProxy(gateway: string,
  credential: Parameters<typeof proxyGrants>[1])
{
  const directory = mkdtempSync(`${tmpdir()}/recall-proxy-`);
  const controlSocket = `${directory}/control.sock`;
  const options = { callerPath: `${directory}/caller`, controlSocket, port: 0 };
  const controlKey = 'b'.repeat(64);
  // Observe the real catalogue without replacing its checks or expiry timer.
  const created = vi.spyOn(proxyModule, 'mcpProxy');
  const runtime = await proxy(gateway, options, undefined, undefined, controlKey);
  const result = created.mock.results.at(-1);
  created.mockRestore();
  if (result?.type !== returned) {
    await runtime.close();
    throw new Error('Missing production MCP proxy');
  }
  const mcp = result.value;
  const callers = runtime.privateAuthority;
  const registrations = new Map<string, ReturnType<typeof runtime.privateCaller>>();
  /** Track which turn owns each private caller so tests can revoke them separately. */
  function register(binding: Parameters<typeof runtime.privateCaller>[0])
  {
    const registration = runtime.privateCaller(binding);
    registrations.set(binding.turnId, registration);
    return registration;
  }
  /** Send a real catalogue or grant command through the socket owned by this test. */
  function control<Command extends Parameters<typeof proxyControl>[1]>(path: string, input: Command)
  {
    return proxyControl(path, input, controlSocket, controlKey);
  }
  /** Leave no listener or temporary control socket behind when the test ends. */
  async function close()
  {
    await runtime.close();
    const removal = { recursive: true, force: true };
    rmSync(directory, removal);
  }
  const grant = proxyGrants(control, credential);
  return { mcp, callers, registrations, register, control, close, grant,
    approvals: runtime.approvals, url: runtime.url, caller: runtime.caller };
}
