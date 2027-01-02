/** @file Keep the Kubernetes replies independent of the shutdown receipt reader. */

/** Match the backup Job's namespace in both the list and its watch. */
export const backupNamespace = 'pilot-source';

/** Require a namespace and the exact server deployment label before stopping writers. */
export const listServers = '/api/v1/namespaces/pilot-source/pods?labelSelector=app%3Dserver';

/** Follow only the original named Pod from the version read before scaling. */
export const watchServer = '/api/v1/namespaces/pilot-source/pods?' +
  'fieldSelector=metadata.name%3Dserver-original&watch=true&resourceVersion=731&timeoutSeconds=2';

/** Keep the Kubernetes examples independent of the values accepted by the backup reader. */
export const ExampleWatch = {
  /** Report a change before the Pod disappears. */
  Modified: 'MODIFIED',
  /** Report the last known state when Kubernetes deletes the Pod. */
  Deleted: 'DELETED',
  /** Report a watch that can no longer follow the original resource version. */
  Error: 'ERROR',
} as const;

/** Distinguish a running Pod from a successful termination in the sample replies. */
export const ExamplePhase = {
  /** The writer may still have pending usage records. */
  Running: 'Running',
  /** All containers have stopped successfully. */
  Succeeded: 'Succeeded',
} as const;

const normalExit = 'Completed';
const metadata = {
  name: 'server-original',
  namespace: backupNamespace,
  labels: { app: 'server' },
  uid: 'pod-original',
};
const container = {
  name: 'models',
  restartCount: 1,
  containerID: 'containerd://original-container',
};
const running = { ...container, ready: true, state: { running: {} } };

/** Give the backup a running container with an older restart to ignore. */
export function writerList()
{
  const status = { phase: ExamplePhase.Running, containerStatuses: [running] };
  return { metadata: { resourceVersion: '731' }, items: [{ metadata, status }] };
}

/** Represent the final watch event for the current container, including its own marker. */
export function completedWriter(
  phase: typeof ExamplePhase[keyof typeof ExamplePhase] = ExamplePhase.Succeeded,
)
{
  const deleted = { ...metadata, deletionTimestamp: '2026-12-01T13:22:24Z' };
  const terminated = {
    reason: normalExit,
    message: 'opencrane.gateway.usage-saved.v1',
    exitCode: 0,
    signal: 0,
    containerID: container.containerID,
  };
  const finished = { ...container, ready: false, state: { terminated } };
  const status = { phase, containerStatuses: [finished] };
  return { type: ExampleWatch.Deleted, object: { metadata: deleted, status } };
}
