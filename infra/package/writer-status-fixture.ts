/** @file Keep the Kubernetes replies independent of the shutdown receipt reader. */

/** Match the backup Job's namespace in both the list and its watch. */
export const backupNamespace = 'pilot-source';

/** Require a namespace and the exact server deployment label before stopping writers. */
export const listServers = '/api/v1/namespaces/pilot-source/pods?labelSelector=app%3Dserver';

/** Follow only the original named Pod from the version read before scaling. */
export const watchServer = '/api/v1/namespaces/pilot-source/pods?' +
  'fieldSelector=metadata.name%3Dserver-original&watch=true&resourceVersion=731&timeoutSeconds=2';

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
  const status = { phase: 'Running', containerStatuses: [running] };
  return { metadata: { resourceVersion: '731' }, items: [{ metadata, status }] };
}

/** Represent the final watch event for the current container, including its own marker. */
export function completedWriter()
{
  const deleted = { ...metadata, deletionTimestamp: '2026-12-01T13:22:24Z' };
  const terminated = {
    reason: 'Completed',
    message: 'opencrane.gateway.usage-saved.v1',
    exitCode: 0,
    signal: 0,
    containerID: container.containerID,
  };
  const finished = { ...container, ready: false, state: { terminated } };
  const status = { phase: 'Succeeded', containerStatuses: [finished] };
  return { type: 'DELETED', object: { metadata: deleted, status } };
}
