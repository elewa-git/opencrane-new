/** @file Run the Computer proxy on an ephemeral port with a test-owned control socket. */

import { proxy } from '../../../src/gateway/proxy.ts';
import { proxyControl } from '../../../src/gateway/proxy-control.ts';

/** Each local proxy accepts commands only on its own socket. Close it before removing the files. */
export async function localTestProxy(gateway: string, callerPath: string, controlSocket: string)
{
  const options = { callerPath, controlSocket, port: 0 };
  const runtime = await proxy(gateway, options);

  /** Apply or remove a turn grant and its tool catalogue on this instance. */
  function control(path: string, target: Parameters<typeof proxyControl>[1])
  {
    return proxyControl(path, target, controlSocket);
  }

  const { caller, close, privateCaller, url } = runtime;
  return { caller, close, control, privateCaller, url };
}
