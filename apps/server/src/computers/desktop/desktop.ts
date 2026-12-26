/** @file Confirm the selected Pod identity before opening a read-only desktop stream. */
import { execFile, spawn } from 'node:child_process';
import { Duplex } from 'node:stream';
import { promisify } from 'node:util';

import { z } from 'zod';

import type { DesktopTiming, LiveViewOptions } from '@opencrane/computers-viewing/options';
import { timeStage, ViewOutcome, ViewStage } from '@opencrane/computers-viewing/timing';

// Runs inside the selected Pod. Passwords never cross the Kubernetes connection.
// Stderr is ignored because it may contain credentials or grow without line breaks.
const connect = `import { readFileSync } from 'node:fs';
import WebSocket, { createWebSocketStream } from '/app/node_modules/ws/wrapper.mjs';
if (process.env['POD_UID'] !== expectedUid) process.exit(1);
process.setgroups([]); process.setgid(1002); process.setuid(1002);
const { viewer } = JSON.parse(readFileSync('/home/desktop/credentials.json', 'utf8'));
const ws = new WebSocket('ws://127.0.0.1:6901/websockify', 'binary', {
  origin: 'http://opencrane.local',
  headers: { authorization: 'Basic '+Buffer.from('viewer:'+viewer).toString('base64') },
  perMessageDeflate: false, maxPayload: 4194304, handshakeTimeout: 5000,
});
const stream = createWebSocketStream(ws);
stream.on('error', () => process.exit(1)); ws.on('close', () => process.exit(0));
process.stdin.pipe(stream).pipe(process.stdout);
process.stdin.on('end', () => ws.terminate());
setTimeout(() => process.exit(0), 120000).unref();`;

const computerPodLabel = 'computer';
const lookupLimits = { timeout: 5_000, maxBuffer: 2_000_000 };
const execute = promisify(execFile);

type DesktopComputer = Parameters<LiveViewOptions['open']>[0];
const labels = z.record(z.string(), z.string());
const metadata = {
  name: z.string(),
  uid: z.string(),
  deletionTimestamp: z.optional(z.string()),
  labels: z.optional(labels),
};
const podSchema = z.object({ metadata: z.object(metadata) });
const podsSchema = z.object({ items: z.array(podSchema) });

/** Reject another generation, a terminating Pod or an unrelated workload. */
function matchesPod(pod: z.infer<typeof podSchema>, computer: DesktopComputer)
{
  return pod.metadata.name === computer.computerId
    && pod.metadata.uid === computer.podUid
    && !pod.metadata.deletionTimestamp
    && pod.metadata.labels?.['app'] === computerPodLabel;
}

/** Tie the lifetime of the child process to both halves of the stream. */
function desktopStream(child: ReturnType<typeof spawn>)
{
  if (!child.stdin || !child.stdout) {
    throw new Error('Desktop transport streams unavailable');
  }
  const streams = { readable: child.stdout, writable: child.stdin };
  const stream = Duplex.from(streams);

  /** Terminate the command if the viewer leaves or the connection breaks. */
  function stopChild()
  {
    child.kill();
  }

  /** Stop delivery as soon as either side of the command closes. */
  function closeStream()
  {
    stream.destroy();
  }

  /** Report a failed command without exposing its arguments to the viewer. */
  function unavailable()
  {
    stream.destroy(new Error('Desktop transport unavailable'));
  }

  stream.on('error', stopChild);
  child.stdin.on('error', closeStream);
  child.stdout.on('error', closeStream);
  child.once('error', unavailable);
  child.once('exit', closeStream);
  stream.once('close', stopChild);
  return stream;
}

/** Open an authenticated stream without giving the browser desktop credentials. */
export function desktopConnection(kubeconfig: string, namespace: string): LiveViewOptions['open']
{
  if (!kubeconfig || !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u.test(namespace)) {
    throw new Error('Invalid desktop configuration');
  }
  const args = ['--kubeconfig', kubeconfig, '--namespace', namespace];
  /** Bind the desktop connection to the Pod that produced the ready event. */
  async function open(computer: DesktopComputer, observe?: DesktopTiming)
  {
    if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u.test(computer.computerId) || !computer.podUid) {
      throw new Error('Unbound desktop');
    }

    /** Verify the Pod identity again before connecting to the running computer. */
    async function lookupPod()
    {
      const lookupArgs = [...args, 'get', 'pods', '-l', `app=${computerPodLabel}`, '-o', 'json'];
      const result = await execute('kubectl', lookupArgs, lookupLimits);
      const pods = podsSchema.parse(JSON.parse(result.stdout));

      /** Check this candidate against the saved computer identity. */
      function matchesCurrentPod(pod: z.infer<typeof podSchema>)
      {
        return matchesPod(pod, computer);
      }
      const podMatches = pods.items.some(matchesCurrentPod);
      if (!podMatches)
        throw new Error('Desktop generation changed');
    }

    /** Tell the viewer when the lookup starts. */
    function reportLookupStarted()
    {
      observe?.(ViewStage.Pod, ViewOutcome.Started, 0);
    }

    /** Pass the successful lookup duration to the viewer. */
    function reportLookupSucceeded(durationMs: number)
    {
      observe?.(ViewStage.Pod, ViewOutcome.Succeeded, durationMs);
    }

    /** Report the lookup time without forwarding the underlying error. */
    function reportLookupFailed(_error: Error | undefined, durationMs: number)
    {
      observe?.(ViewStage.Pod, ViewOutcome.Failed, durationMs);
    }
    await timeStage(lookupPod, reportLookupStarted, reportLookupSucceeded, reportLookupFailed);
    const script = `const expectedUid = ${JSON.stringify(computer.podUid)};\n${connect}`;
    const command = [...args, 'exec', '-i', computer.computerId, '-c', 'computer', '--',
      'node', '--input-type=module', '-e', script];
    const stdio = ['pipe', 'pipe', 'ignore'] as const;
    const processOptions = { stdio: [...stdio] };
    const child = spawn('kubectl', command, processOptions);
    return desktopStream(child);
  }
  return open;
}
