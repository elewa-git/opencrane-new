/** @file Send grant and catalogue commands to the local proxy. */

import { request, type IncomingMessage } from 'node:http';
import type { JsonValue } from '../json/message.types.ts';

/** Address either a catalogue load or a turn. The recipient checks each action's other fields. */
type ControlTarget = { loadKey: string } | { turnId: string };

/** Describe the approval that can be installed or withdrawn for this thread. */
type GrantRequest = {
  thread: string;
  turnId: string;
  conversation: string;
  token: string;
  expires: number;
};

/** Forward the saved generation so the receiver can check it against the installed identity. */
type GrantCredential = {
  computer: string;
  generation: JsonValue | undefined;
};

/** Match the bridge command to the proxy listener on the Computer's private socket. */
export const ProxyControlPath = {
  /** Register the tools available to a turn. */
  Catalogue: '/catalogue',
  /** Confirm that the client has discovered the registered tools. */
  Ready: '/catalogue/ready',
  /** Withdraw a tool list when its session ends. */
  DropCatalogue: '/catalogue/drop',
  /** Revoke the thread's grant and cancel calls still in progress. */
  Drop: '/drop',
  /** Allow a thread to call the gateway until its turn grant expires. */
  Grant: '/grant',
} as const;

/** Connect only the local bridge to the proxy through this Unix socket. */
export const proxyControlSocket = '/run/codex/control.sock';

const noControlKey = '';

/** Wait for confirmation of a command sent through the local control socket. */
export function proxyControl(path: string, input: ControlTarget,
  socketPath = proxyControlSocket, controlKey = noControlKey)
{
  /** Send a JSON command with the control credential. */
  function send(resolve: () => void, reject: (error: Error) => void)
  {
    /** Drain the response before completing the request. */
    function receive(response: IncomingMessage)
    {
      response.resume();
      /** Accept only a successful control response. */
      function end()
      {
        if (response.statusCode === 200)
          resolve();
        else
          reject(new Error('Proxy control request refused'));
      }
      response.on('end', end);
      response.on('error', reject);
    }
    const headers = { authorization: `Bearer ${controlKey}` };
    const options = { socketPath, path, method: 'POST', headers };
    const outgoing = request(options, receive);
    /** Close the request if the proxy fails to respond in time. */
    function timeout()
    {
      outgoing.destroy(new Error('Proxy control request timed out'));
    }
    outgoing.on('error', reject);
    const timeoutMs = path === ProxyControlPath.Ready ? 11_000 : 5000;
    outgoing.setTimeout(timeoutMs, timeout);
    outgoing.end(JSON.stringify(input));
  }
  return new Promise<void>(send);
}

/** Connect thread grants to the current computer credential. */
export function proxyGrants(control: (path: string, input: GrantRequest) => Promise<void>,
  credential: () => GrantCredential)
{
  /** Install the turn grant or withdraw access when the token is empty. */
  function grant(thread: string, conversation: string, token: string,
    expires: number, turnId: string)
  {
    const input = { thread, turnId, conversation, token, expires };
    if (!token) {
      return control(ProxyControlPath.Drop, input);
    }
    const identity = credential();
    const request = { ...input, ...identity, inputGeneration: 1 };
    return control(ProxyControlPath.Grant, request);
  }
  return grant;
}
