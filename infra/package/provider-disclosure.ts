import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

/** Inspect the response before the browser driver reads or records it. */
export function assertNoBrowserDisclosure(secrets: readonly string[], body: string): void {
  for (const secret of secrets) {
    assert(!body.includes(secret), 'An API reply disclosed a key');
  }
}

type KubeCommand = (args: string[], input?: string) => Promise<string>;
type ServerReplacement = { uid: string; namespace: string };

type ArtifactReader = {
  readLocalValues: () => Promise<string>;
  readInstalledValues: () => Promise<string>;
  kube: KubeCommand;
};

/** Check private input without including its contents in a failure. */
function checkArtifact(content: string, secrets: readonly string[], source: string,
  requireContent = true): void {
  assert(!requireContent || content.trim(), `Missing ${source} evidence`);
  for (const secret of secrets) {
    assert(!content.includes(secret), 'A public artifact disclosed a key');
  }
}

const resourceName = z.string().regex(/^[a-z0-9][a-z0-9.-]*$/u);
const containerName = z.object({ name: resourceName });
const containerStatus = containerName.extend({
  containerID: z.string().min(1),
  restartCount: z.int().nonnegative(),
});
const podList = z.object({
  items: z.array(z.object({
    metadata: z.object({
      name: resourceName,
      uid: resourceName,
      resourceVersion: z.string().min(1),
      labels: z.object({ app: z.string() }),
    }),
    spec: z.object({ containers: z.array(containerName), initContainers: z.array(containerName)
      .default([]) }),
    status: z.object({ containerStatuses: z.array(containerStatus),
      initContainerStatuses: z.array(containerStatus).default([]) }),
  })),
});
type Pod = z.infer<typeof podList>['items'][number];
type ContainerStatus = z.infer<typeof containerStatus>;
type PodStatus = {
  name: string;
  app: string;
  resourceVersion: string;
  containers: Map<string, ContainerStatus>;
};
type PodInventory = Map<string, PodStatus>;
type ScanState = { pods: PodInventory; checkedPreviousLogs: number };
type LogCounts = { checkedCurrentLogs: number; checkedPreviousLogs: number };

/** Require a status for every declared container, in its own regular or init group. */
function addContainerStatuses(target: PodStatus['containers'],
  containers: z.infer<typeof containerName>[], statuses: ContainerStatus[]): void {
  assert(containers.length === statuses.length, 'Missing container status evidence');
  for (const { name } of containers) {
    /** Find the status so a quiet container still needs a recorded instance. */
    function sameContainer(entry: ContainerStatus): boolean {
      return entry.name === name;
    }
    const status = statuses.find(sameContainer);
    assert(status && !target.has(name), 'Missing container status evidence');
    target.set(name, status);
  }
}

/** Locate every expected pod and check its required regular containers. */
function requireContainers(pods: Pod[], app: string, names: string[]): void {
  /** Find all replicas so each required pod is checked. */
  function belongsToApp(pod: Pod): boolean {
    return pod.metadata.labels.app === app;
  }
  const matching = pods.filter(belongsToApp);
  assert(matching.length > 0, 'Missing expected pod evidence');
  for (const pod of matching) {
    const namesInPod = Array.from(pod.spec.containers, containerNameOf);
    for (const name of names) {
      assert(namesInPod.includes(name), 'Missing expected container evidence');
    }
  }
}

/** Read a name from a pod's container specification. */
function containerNameOf(container: z.infer<typeof containerName>): string {
  return container.name;
}

/** Take a fresh inventory so log reads can be checked against pod and container changes. */
async function readPodInventory(kube: KubeCommand, secrets: readonly string[]): Promise<PodInventory> {
  const args = ['get', 'pods', '-l', 'app in (server,model-qualification)', '-o', 'json'];
  const content = await kube(args);
  checkArtifact(content, secrets, 'pod list');
  const { items } = podList.parse(JSON.parse(content));
  requireContainers(items, 'server', ['server', 'models']);
  requireContainers(items, 'model-qualification', ['stand-in']);
  const pods: PodInventory = new Map();
  for (const { metadata, spec, status } of items) {
    assert(!pods.has(metadata.uid), 'Duplicate pod identity in evidence');
    const containers: PodStatus['containers'] = new Map();
    addContainerStatuses(containers, spec.containers, status.containerStatuses);
    addContainerStatuses(containers, spec.initContainers, status.initContainerStatuses);
    const { uid, name, resourceVersion, labels } = metadata;
    pods.set(uid, { name, app: labels.app, resourceVersion, containers });
  }
  return pods;
}

/** Read each newly stopped instance while kubectl still has its previous log. */
async function checkPodLogs(pod: PodStatus, before: PodStatus | undefined, kube: KubeCommand,
  secrets: readonly string[], includeCurrent: boolean): Promise<number> {
  let checked = 0;
  for (const [name, status] of pod.containers) {
    const previousStatus = before?.containers.get(name);
    const checkedRestarts = previousStatus?.restartCount ?? 0;
    const newRestarts = status.restartCount - checkedRestarts;
    assert(newRestarts >= 0 && newRestarts <= 1, 'Missing older container log evidence');
    if (previousStatus) {
      assert((newRestarts === 0) === (previousStatus.containerID === status.containerID),
        'Container identity differs from its recorded restart count');
    }
    const args = ['logs', pod.name, '-c', name, '--tail=-1'];
    // A successful empty read counts for a quiet container. The server and stand-in log at startup.
    const expectsOutput = name === 'server' || name === 'stand-in';
    if (newRestarts === 1) {
      const previous = await kube([...args, '--previous']);
      checkArtifact(previous, secrets, 'previous container log', expectsOutput);
      checked++;
    }
    if (includeCurrent) {
      const current = await kube(args);
      checkArtifact(current, secrets, 'current container log', expectsOutput);
    }
  }
  return checked;
}

/** Refuse a pod that disappeared before all of its previous instances could be checked. */
function assertRetainedPods(before: PodInventory, now: PodInventory): void {
  for (const [uid, priorPod] of before) {
    const pod = now.get(uid);
    assert(pod && pod.name === priorPod.name && pod.app === priorPod.app,
      'Pod evidence disappeared between log inspections');
    assert(pod.containers.size === priorPod.containers.size, 'Container evidence changed');
    for (const name of priorPod.containers.keys()) {
      assert(pod.containers.has(name), 'Container evidence changed');
    }
  }
}

/** Ask Kubernetes to refuse deletion if the server changed after the last log read. */
async function deleteScannedServer(kube: KubeCommand, pods: PodInventory,
  replacement: ServerReplacement): Promise<void> {
  const { uid, namespace } = replacement;
  const server = pods.get(uid);
  assert(server?.app === 'server', 'Missing server pod to replace');
  // A raw request needs the verified namespace in its path as well as the kubectl flags.
  const target = resourceName.parse(namespace);
  const path = `/api/v1/namespaces/${target}/pods/${server.name}`;
  const preconditions = { uid, resourceVersion: server.resourceVersion };
  const options = { apiVersion: 'v1', kind: 'DeleteOptions', preconditions };
  const args = ['delete', '--raw=' + path, '-f', '-'];
  await kube(args, JSON.stringify(options));
  // Raw deletion returns before the old pod has finished shutting down.
  const waitArgs = ['wait', '--for=delete', 'pod/' + server.name, '--timeout=180s'];
  await kube(waitArgs);
}

/** Keep only identities, versions and counts, and refuse restarts missed between inspections. */
export function providerLogHistory(kube: KubeCommand, secrets: readonly string[]) {
  let state: ScanState = { pods: new Map(), checkedPreviousLogs: 0 };
  let retiredServerUid: string | undefined;
  let checking = false;

  /** Count only reads bracketed by matching inventories. */
  async function checkLogs(includeCurrent: boolean, replacement?: ServerReplacement):
    Promise<LogCounts> {
    assert(!checking, 'Log inspections must run in order');
    checking = true;
    try {
      const before = await readPodInventory(kube, secrets);
      assertRetainedPods(state.pods, before);
      assert(!retiredServerUid || !before.has(retiredServerUid),
        'Expected the scanned server pod to be replaced');
      let checkedCurrentLogs = 0;
      let checkedPreviousLogs = state.checkedPreviousLogs;
      for (const [uid, pod] of before) {
        const previous = state.pods.get(uid);
        checkedPreviousLogs += await checkPodLogs(pod, previous, kube, secrets, includeCurrent);
        if (includeCurrent) checkedCurrentLogs += pod.containers.size;
      }
      const after = await readPodInventory(kube, secrets);
      // Compare the parsed maps without exposing their contents in assertion errors.
      assert(isDeepStrictEqual(before, after), 'Container evidence changed during log inspection');
      if (replacement) {
        await deleteScannedServer(kube, after, replacement);
        after.delete(replacement.uid);
      }
      retiredServerUid = replacement?.uid;
      state = { pods: after, checkedPreviousLogs };
      return { checkedCurrentLogs, checkedPreviousLogs };
    } finally {
      checking = false;
    }
  }

  /** Check each new previous log before a later restart can overwrite it. */
  async function checkPrevious(): Promise<void> {
    await checkLogs(false);
  }

  /** Count current logs in this scan and all previous instances read throughout the journey. */
  function checkCurrentAndPrevious(): Promise<LogCounts> {
    return checkLogs(true);
  }

  /** Retire only the exact server instance whose logs passed inspection. */
  function checkAndDeleteServer(uid: string, namespace: string): Promise<LogCounts> {
    const replacement = { uid, namespace };
    return checkLogs(true, replacement);
  }

  return { checkPrevious, checkCurrentAndPrevious, checkAndDeleteServer };
}

const valuesEvidence = z.record(z.string(), z.unknown());
const manifestEvidence = z.object({ items: z.array(z.unknown()).min(1) });

/** Refuse missing Helm values even when the reader returned valid JSON. */
function checkValues(content: string, secrets: readonly string[], source: string): void {
  checkArtifact(content, secrets, source);
  const values = valuesEvidence.parse(JSON.parse(content));
  assert(Object.keys(values).length > 0, `Missing ${source} evidence`);
}

/** Check the final artifacts and include previous instances already read during this journey. */
export async function checkProviderArtifacts(reader: ArtifactReader, secrets: readonly string[],
  history = providerLogHistory(reader.kube, secrets)): Promise<LogCounts> {
  const values = await reader.readLocalValues();
  checkValues(values, secrets, 'local values');
  const installed = await reader.readInstalledValues();
  checkValues(installed, secrets, 'installed values');
  const manifests = await reader.kube(
    ['get', 'deployment,statefulset,cronjob,job,configmap', '-o', 'json']);
  checkArtifact(manifests, secrets, 'manifest');
  manifestEvidence.parse(JSON.parse(manifests));
  return history.checkCurrentAndPrevious();
}
