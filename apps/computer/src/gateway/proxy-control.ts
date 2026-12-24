/** @file Send grant and catalogue commands to the local proxy. */

import { request, type IncomingMessage } from 'node:http';

/** Wait for confirmation of a command sent through the local control socket. */
export function proxyControl(path: string, input: unknown,
  socketPath = '/run/codex/control.sock', controlKey = '') {
  /** Send a JSON command with the control credential. */
  function send(resolve: () => void, reject: (error: Error) => void) {
    /** Drain the response before completing the request. */
    function receive(response: IncomingMessage) {
      response.resume();
      /** Accept only a successful control response. */
      function end() {
        if (response.statusCode === 200) resolve();
        else reject(new Error('Proxy control request refused'));
      }
      response.on('end', end);
      response.on('error', reject);
    }
    const headers = { authorization: `Bearer ${controlKey}` };
    const options = { socketPath, path, method: 'POST', headers };
    const outgoing = request(options, receive);
    /** Close the request if the proxy fails to respond in time. */
    function timeout() { outgoing.destroy(new Error('Proxy control request timed out')); }
    outgoing.on('error', reject);
    const timeoutMs = path === '/catalogue/ready' ? 11_000 : 5000;
    outgoing.setTimeout(timeoutMs, timeout);
    outgoing.end(JSON.stringify(input));
  }
  return new Promise<void>(send);
}

/** Connect thread grants to the current computer credential. */
export function proxyGrants(control: (path: string, input: unknown) => Promise<void>,
  credential: () => { computer: string; generation: unknown }) {
  /** Install the turn grant or withdraw access when the token is empty. */
  function grant(thread: string, conversation: string, token: string,
    expires: number, turnId: string) {
    const input = { thread, turnId, conversation, token, expires };
    if (!token) {
      return control('/drop', input);
    }
    const identity = credential();
    const request = { ...input, ...identity, inputGeneration: 1 };
    return control('/grant', request);
  }
  return grant;
}
