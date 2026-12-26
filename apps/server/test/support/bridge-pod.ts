/** @file Run the real Computer bridge with a counting driver in a disposable Kubernetes namespace. */

import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { until } from '@opencrane/authz/testing';
import {
  computerTemplate, fixtureImage, podImage,
} from '../../../../tests/fixtures/computer/pod-template.ts';

const run = promisify(execFile);

/** Kubernetes resources created in the disposable test namespace. */
const resourceKinds = {
  /** Retain the report journal when the bridge process is replaced. */
  storage: 'PersistentVolumeClaim',
  /** Run the driver independently of the Server process. */
  bridge: 'Pod',
} as const;

/** Wait for proxy termination without exposing the event's untyped argument list. */
async function waitForExit(child: ReturnType<typeof spawn>): Promise<void>
{
  await once(child, 'exit');
}

/** Subscribe to the exit event before signalling the process. */
async function stopProxy(child: ReturnType<typeof spawn>): Promise<void>
{
  const exited = waitForExit(child);
  child.kill();
  await exited;
}

/** A private namespace/PVC runs the real bridge with a durable counting Codex boundary. */
export async function bridgePod() {
  const namespace = `bridge-fence-${randomUUID().slice(0, 8)}`, directory = await mkdtemp(`${tmpdir()}/bridge-pod-`);
  const kubectl = async (...args: string[]) => (await run('kubectl', ['--context=k3d-ocn', '-n', namespace, ...args], { timeout: 120_000 })).stdout;
  let forwarding: ReturnType<typeof spawn> | undefined;
  const close = async () => {
    if (forwarding && forwarding.exitCode === null && forwarding.signalCode === null) {
      await stopProxy(forwarding);
      forwarding = undefined;
    }
    await kubectl('delete', 'namespace', namespace, '--wait=false'); await rm(directory, { recursive: true, force: true });
  };
  await kubectl('create', 'namespace', namespace);
  try {
    const { hostImage } = await computerTemplate();
    const image = fixtureImage('bridge-fence', namespace);
    const dockerfile = `${directory}/Dockerfile`;
    await writeFile(dockerfile, `FROM ${hostImage}
WORKDIR /app
COPY src /app/src/
CMD ["node", "--experimental-strip-types", "/driver/driver.mjs"]
`);
    await run('docker', ['build', '-f', dockerfile, '-t', image, 'apps/computer'], { timeout: 120_000 });
    await run('docker', ['push', image], { timeout: 120_000 });
    await writeFile(`${directory}/driver.mjs`, `import { createServer } from 'node:http';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { bridgeChannel } from '/app/src/bridge/channel.ts';
const server = createServer((req, res) => {
  if (req.url === '/complete') channel.notification({ method: 'turn/completed', params: { threadId: 'thread', turn: { status: 'completed' } } });
  res.end(String(existsSync('/disk/runs') ? readFileSync('/disk/runs', 'utf8').trim().split('\\n').length : 0));
});
const channel = bridgeChannel(server, {
  journal: '/disk/reports', credential: () => ({ value: 'computer', expiresAt: Date.now()+600000 }),
  grant: async () => {}, rpc: async method => { if (method === 'turn/start') appendFileSync('/disk/runs', 'run\\n', { flush: true }); return { thread: { id: 'thread' } }; },
});
server.listen(8081, '0.0.0.0');
`);
    await kubectl('create', 'configmap', 'driver', `--from-file=${directory}/driver.mjs`);
    await writeFile(`${directory}/pvc.json`, JSON.stringify({ apiVersion: 'v1', kind: resourceKinds.storage, metadata: { name: 'disk' }, spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: '1Gi' } } } }));
    await kubectl('apply', '-f', `${directory}/pvc.json`);
    const pod = { apiVersion: 'v1', kind: resourceKinds.bridge, metadata: { name: 'bridge' }, spec: { automountServiceAccountToken: false, runtimeClassName: 'gvisor', containers: [{ name: 'bridge', image: podImage(image), ports: [{ containerPort: 8081 }], volumeMounts: [{ name: 'disk', mountPath: '/disk' }, { name: 'driver', mountPath: '/driver' }] }], volumes: [{ name: 'disk', persistentVolumeClaim: { claimName: 'disk' } }, { name: 'driver', configMap: { name: 'driver' } }] } };
    await writeFile(`${directory}/pod.json`, JSON.stringify(pod));
    async function start() {
      await kubectl('apply', '-f', `${directory}/pod.json`);
      await kubectl('wait', '--for=condition=Ready', 'pod/bridge', '--timeout=120s');
      forwarding = spawn('kubectl', ['--context=k3d-ocn', 'proxy', '--port=0', '--address=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
      let output = ''; forwarding.stdout?.on('data', (value: Buffer) => { output += value.toString(); });
      await until(() => { if (forwarding?.exitCode !== null) throw new Error('Kubernetes proxy exited'); return /127.0.0.1:(\d+)/u.test(output); });
      const port = /127.0.0.1:(\d+)/u.exec(output)![1];
      const url = `http://127.0.0.1:${port}/api/v1/namespaces/${namespace}/pods/bridge:8081/proxy`;
      await until(async () => { try { return (await fetch(url)).ok; } catch { return false; } });
      return url;
    }
    let url = await start();
    return { get url() { return url; }, runs: async () => Number(await (await fetch(url)).text()),
      complete: async () => { await fetch(`${url}/complete`); },
      async replace() {
        await stopProxy(forwarding!);
        forwarding = undefined;
        await kubectl('delete', 'pod', 'bridge', '--wait=true'); url = await start();
      }, close };
  } catch (error) { await close(); throw error; }
}
