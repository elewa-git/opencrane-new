/** @file Run the supervisor stop command for the chat bridge and limit the reply size and time. */
import { spawn } from 'node:child_process';
import { z } from 'zod';
import type { StopExecution, StopInput, StopReply } from '@opencrane/computers-viewing/control-options';

/** Limit the output before parsing or trusting the supervisor's reply. */
const maximumReplyBytes = 16_384;
/** Bound the Kubernetes command separately from the request's overall deadline. */
const commandTimeoutMs = 15_000;
/** Terminate the child on failure even when the remote command stops responding. */
const killSignal = 'SIGKILL';
/** The bridge must never receive private process details in an error. */
const unavailable = 'Stop unavailable';

/** Keep the original JSON value so the receipt check can reject unexpected keys. */
function isParsedReply<Reply>(value: Reply)
{
  // JSON.parse checks nested syntax. Leave contents and number ranges to the receipt check.
  const kind = typeof value;
  return kind === 'object' || kind === 'string' || kind === 'number' || kind === 'boolean';
}

const supervisorReply = z.custom<StopReply>(isParsedReply);

/** Send an authenticated stop request to the root supervisor through Kubernetes. */
export function executorStop(kubeconfig: string, namespace: string): StopExecution
{
  /** Bind the stop request to the selected computer. */
  function stop(input: StopInput)
  {
    if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u.test(input.computerId))
      return Promise.reject(new Error(unavailable));
    const args = ['--kubeconfig', kubeconfig, '--namespace', namespace,
      'exec', '-i', input.computerId, '-c', 'computer', '--',
      '/usr/bin/env', '-u', 'NODE_OPTIONS', '/usr/local/bin/node', '--disable-sigusr1',
      '--experimental-strip-types', '/app/src/stop-executor.ts'];

    /** Read a bounded reply without copying process details from the error stream. */
    function execute(resolve: (value: StopReply) => void, reject: (error: Error) => void)
    {
      const options = { stdio: ['pipe', 'pipe', 'ignore'] as ['pipe', 'pipe', 'ignore'],
        timeout: commandTimeoutMs, killSignal } as const;
      const child = spawn('kubectl', args, options);
      let output = '';

      /** Report a failed stop without disclosing process details. */
      function failed()
      {
        child.kill(killSignal);
        reject(new Error(unavailable));
      }

      /** Check the byte limit before adding a block to the buffered reply. */
      function collect(chunk: Buffer)
      {
        if (Buffer.byteLength(output) + chunk.length > maximumReplyBytes)
        {
          failed();
          return;
        }
        output += chunk.toString();
      }

      /** Accept a reply only after the command has succeeded. */
      function finished(code: number | null)
      {
        if (code !== 0)
          return failed();
        try
        {
          resolve(supervisorReply.parse(JSON.parse(output)));
        }
        catch
        {
          failed();
        }
      }
      child.stdout.on('data', collect);
      child.stdout.on('error', failed);
      child.stdin.on('error', failed);
      child.on('error', failed);
      child.once('close', finished);
      child.stdin.end(JSON.stringify(input));
    }
    return new Promise<StopReply>(execute);
  }
  return stop;
}
