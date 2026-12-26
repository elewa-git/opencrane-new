/** @file Require a clean exit from the same writer the backup saw before stopping its Pod. */
import { z } from 'zod';

type Kubectl = (args: string[]) => Promise<string>;
type Writer = { deployment: string; container: string; receipt: string };

/** Follow changes to the observed Pod through its final deletion. */
const WatchEvent = { Change: 'MODIFIED', Delete: 'DELETED' } as const;
/** Require a running writer before shutdown and a terminal phase before capture. */
const PodPhase = { Running: 'Running', Succeeded: 'Succeeded', Failed: 'Failed' } as const;
const completed = 'Completed';
const replaySeconds = 2;
const refusal = 'Writer shutdown could not be confirmed';
const text = z.string();
const name = text.regex(/^[a-z0-9][a-z0-9.-]*$/u);
const identifier = text.min(1);
const timestamp = z.iso.datetime();
/** Only a complete list can establish which Pod must confirm shutdown. */
const endOfList = '';
/** A watch starting at zero may miss a transition after the initial list. */
const anyResourceVersion = '0';
const noContinuation = z.literal(endOfList);
const phase = z.enum(PodPhase);
const moment = z.object({});
const integer = z.int();
const terminated = z.object({
  exitCode: z.int(),
  signal: integer.optional(),
  reason: text.optional(),
  message: text.optional(),
  containerID: identifier.optional(),
});
const state = z.object({
  running: moment.optional(),
  waiting: moment.optional(),
  terminated: terminated.optional(),
});
const container = z.object({
  name,
  containerID: identifier.optional(),
  restartCount: integer.nonnegative(),
  ready: z.boolean(),
  state,
});
const pod = z.object({
  metadata: z.object({
    name,
    namespace: name,
    uid: identifier,
    labels: z.object({ app: name }),
    deletionTimestamp: timestamp.optional(),
  }),
  status: z.object({ phase, containerStatuses: z.array(container) }),
});
const listing = z.object({
  metadata: z.object({ resourceVersion: identifier, continue: noContinuation.optional() }),
  items: z.tuple([pod]),
});
const update = z.object({ type: z.enum(WatchEvent), object: pod });

/** Ignore other containers and never accept the previous process's lastState as evidence. */
function currentProcess(writer: Writer, current: z.infer<typeof pod>)
{
  /** Ignore sidecars when selecting the process that must confirm its final write. */
  function matches(entry: z.infer<typeof container>)
  {
    return entry.name === writer.container;
  }

  const selected = current.status.containerStatuses.filter(matches);
  const [process] = selected;
  if (selected.length !== 1 || !process?.containerID || process.state.waiting)
    throw new Error(refusal);
  return process;
}

/** The acknowledgement, clean exit and identity must all belong to one terminating process. */
function requireReceipt(writer: Writer, current: z.infer<typeof pod>, status: z.infer<typeof container>)
{
  const result = status.state.terminated;
  if (!result || !current.metadata.deletionTimestamp || status.ready || status.state.running)
    throw new Error(refusal);
  if (result.containerID !== status.containerID || result.message !== writer.receipt)
    throw new Error(refusal);
  if (result.exitCode !== 0 || result.signal || result.reason !== completed)
    throw new Error(refusal);
}

/** Follow changes from the observed version. Never restart at a newer snapshot after a gap. */
function checkHistory(writer: Writer, original: z.infer<typeof pod>, history: string)
{
  const initial = currentProcess(writer, original);
  const expected = original.metadata;
  const records = history.trimEnd();
  let exited = false;
  let deleted = false;
  for (const record of records.split('\n'))
  {
    const { type, object } = update.parse(JSON.parse(record));
    const { name, namespace, uid, labels } = object.metadata;
    if (deleted || name !== expected.name || namespace !== expected.namespace || uid !== expected.uid)
      throw new Error(refusal);
    const status = currentProcess(writer, object);
    if (labels.app !== writer.deployment || status.containerID !== initial.containerID ||
      status.restartCount !== initial.restartCount)
      throw new Error(refusal);
    deleted = type === WatchEvent.Delete;
    if (deleted && object.status.phase === PodPhase.Running)
      throw new Error(refusal);
    if (!deleted && !exited && status.state.running && !status.state.terminated)
      continue;
    requireReceipt(writer, object, status);
    exited = true;
  }
  if (!deleted)
    throw new Error(refusal);
}

/** Select a single ready writer before scaling and verify its own deletion before capture. */
export async function observeWriterShutdown(kube: Kubectl, writer: Writer)
{
  const namespace = name.parse(process.env['KUBE_NAMESPACE']);
  const pods = `/api/v1/namespaces/${namespace}/pods`;
  const selector = new URLSearchParams({ labelSelector: `app=${writer.deployment}` });
  const response = await kube(['get', '--raw', `${pods}?${selector}`]);
  const prior = listing.parse(JSON.parse(response));
  const [original] = prior.items;
  const { metadata, status } = original;
  if (metadata.namespace !== namespace || metadata.labels.app !== writer.deployment ||
    metadata.deletionTimestamp || status.phase !== PodPhase.Running)
    throw new Error(refusal);
  const current = currentProcess(writer, original);
  if (!current.ready || !current.state.running || current.state.terminated)
    throw new Error(refusal);
  const version = prior.metadata.resourceVersion;
  if (version === anyResourceVersion)
    throw new Error(refusal);
  const parameters = new URLSearchParams({
    fieldSelector: `metadata.name=${metadata.name}`,
    watch: 'true',
    resourceVersion: version,
    timeoutSeconds: String(replaySeconds),
  });

  /** Read the short watch history only after Kubernetes has removed the writer Pod. */
  async function confirmExit(): Promise<void>
  {
    const history = await kube(['get', '--raw', `${pods}?${parameters}`]);
    checkHistory(writer, original, history);
  }
  return confirmExit;
}
