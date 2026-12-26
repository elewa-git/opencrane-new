/** @file Exchange private launch requests and replies with the Computer supervisor. */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Socket } from 'node:net';

const privateLaunchAccepted = 'ok';
const privateLaunchRefused = 'Private launch refused';
const launchTimeoutMs = 5000;
const maxLaunchBytes = 256;
const challengeBytes = 32;

/** Read one complete launch message from the local socket. */
export function launchLine(socket: Socket): Promise<string>
{
  return new Promise(read);
  /** Collect bytes until the message is complete. */
  function read(resolve: (value: string) => void, reject: (error: Error) => void)
  {
    let bytes = '';
    const timer = setTimeout(failed, launchTimeoutMs);
    /** Detach the temporary socket listeners after a result. */
    function cleanup()
    {
      clearTimeout(timer);
      socket.off('data', received);
      socket.off('close', failed);
      socket.off('error', failed);
      socket.pause();
    }
    /** Reject the pending read on a socket failure. */
    function failed()
    {
      cleanup();
      socket.destroy();
      reject(new Error(privateLaunchRefused));
    }
    /** Accept exactly one complete line and refuse extra data. */
    function received(chunk: Buffer)
    {
      bytes += chunk.toString('ascii');
      if (bytes.length > maxLaunchBytes) {
        failed();
        return;
      }
      if (!bytes.includes('\n'))
        return;
      if (!bytes.endsWith('\n') || bytes.indexOf('\n') !== bytes.length - 1) {
        failed();
        return;
      }
      cleanup();
      resolve(bytes.slice(0, -1));
    }
    socket.on('data', received);
    socket.once('close', failed);
    socket.once('error', failed);
    socket.resume();
  }
}

/** Bind this launch response to the supervisor challenge and caller. */
function proof(key: string, challenge: string, caller: string)
{
  const mac = createHmac('sha256', key);
  mac.update(`${challenge}:${caller}`);
  return mac.digest('hex');
}

/** Check the caller response before accepting the launch. */
export async function acceptPrivateLaunch(socket: Socket, key: string)
{
  const nonce = randomBytes(challengeBytes);
  const challenge = nonce.toString('hex');
  socket.write(`${challenge}\n`);
  const reply = await launchLine(socket);
  if (!/^[a-f0-9]{64}:[a-f0-9]{64}$/u.test(reply))
    throw new Error(privateLaunchRefused);
  const caller = reply.slice(0, 64);
  const expected = Buffer.from(proof(key, challenge, caller));
  if (!timingSafeEqual(Buffer.from(reply.slice(65)), expected)) {
    throw new Error(privateLaunchRefused);
  }
  socket.write(`${privateLaunchAccepted}\n`);
  return caller;
}

/** Ask the supervisor to start a private session for the current turn. */
export async function requestPrivateLaunch(socket: Socket, key: string, caller: string)
{
  const challenge = await launchLine(socket);
  if (!/^[a-f0-9]{64}$/u.test(challenge))
    throw new Error(privateLaunchRefused);
  socket.write(`${caller}:${proof(key, challenge, caller)}\n`);
  if (await launchLine(socket) !== privateLaunchAccepted)
    throw new Error(privateLaunchRefused);
}
