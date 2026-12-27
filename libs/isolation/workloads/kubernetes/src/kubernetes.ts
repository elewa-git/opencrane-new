/** @file Check assistant computer ownership and prepare the commands Server and Ops run. */
import { setTimeout as delay } from 'node:timers/promises';

import type { IssuedToken } from '@opencrane/auth-tokens';

import {
  _PodOwnerReferences, _ReadinessConditions, isResource, kubernetesField,
  readResource, resourceItems,
} from './kubernetes-field.ts';
import { namespacePattern, pollIntervalMs, ResourceKind, SandboxMode } from './kubernetes-values.ts';
import type {
  InputProcess, KubernetesResource, KubernetesValue, OperatingMode, QueryResult, SandboxState,
} from './kubernetes.types.ts';

const defaultPool = 'computer';
const defaultStorage = '10Gi';
const claimApiVersion = 'extensions.agents.x-k8s.io/v1beta1';
const assistantLabel = 'sandbox.users.io/assistant';
const computerLabel = 'sandbox.users.io/computer';
const homeVolume = 'home';
const readyCondition = 'Ready';
const confirmed = 'True';
const podTerminated = 'PodTerminated';
const claimTimeoutMs = 60_000;
const refreshLeadMs = 60_000;
const commandTimeoutMs = 30_000;
const queryLimits = { timeout: commandTimeoutMs, maxBuffer: 2_000_000 };

/** Forward cancellation and stop a stalled write without exposing private data on stdout. */
function inputOptions(signal?: AbortSignal)
{
  const stdio: ['pipe', 'ignore', 'pipe'] = ['pipe', 'ignore', 'pipe'];
  return { stdio, signal, timeout: commandTimeoutMs, killSignal: 'SIGKILL' } as const;
}

/**
 * Keep identity labels on both the claim and the Pod.
 * Retain a separate home volume when the Pod stops.
 */
function computerClaim(name: string, assistantId: string, pool: string, storage: string)
{
  const labels = { [computerLabel]: name, [assistantLabel]: assistantId };
  const volume = {
    metadata: { name: homeVolume, labels: { [computerLabel]: name } },
    spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage } } },
  };
  const spec = {
    warmPoolRef: { name: pool },
    lifecycle: { shutdownPolicy: 'Retain' },
    additionalPodMetadata: { labels },
    volumeClaimTemplates: [volume],
  };
  return { apiVersion: claimApiVersion, kind: ResourceKind.Claim, metadata: { name, labels }, spec };
}

/** Read computer identity and deliver short-lived grants through authenticated Pod exec. */
export abstract class SandboxClient
{
  private readonly modes = new Map<string, OperatingMode>();
  private readonly delivered = new Map<string, IssuedToken>();
  /** Use the installation's Kubernetes credentials for every operation. */
  readonly kubeconfig: string;
  /** Limit commands to the configured computer namespace. */
  readonly namespace: string;
  /** Select the pool that supplies each new computer. */
  readonly pool: string;
  /** Set the capacity requested for a new home volume. */
  readonly storage: string;

  /** Ask the app to run a query with the same output and time limits in each service. */
  protected abstract query(args: string[], limits: typeof queryLimits): Promise<QueryResult>;

  /** Ask the app for a process that accepts one payload and reports command errors. */
  protected abstract openInput(args: string[],
    options: ReturnType<typeof inputOptions>): InputProcess;

  /** Bind lifecycle commands to the configured cluster and computer namespace. */
  constructor(kubeconfig: string, namespace: string, pool = defaultPool, storage = defaultStorage)
  {
    this.kubeconfig = kubeconfig;
    this.namespace = namespace;
    this.pool = pool;
    this.storage = storage;
    if (!kubeconfig || !namespacePattern.test(namespace))
    {
      throw new Error('Invalid Kubernetes lifecycle configuration');
    }
  }

  /** Supply the same cluster and namespace to both read and write commands. */
  private args(args: string[])
  {
    return ['--kubeconfig', this.kubeconfig, '--namespace', this.namespace, ...args];
  }

  /** Bound the time and output of each kubectl query so a stalled request can be retried. */
  private async run(...args: string[]): Promise<string>
  {
    const command = this.args(args);
    const response = await this.query(command, queryLimits);
    return response.stdout.trim();
  }

  /** Pass JSON through standard input to keep credentials out of command arguments. */
  private input(args: string[], payload: object, signal?: AbortSignal): Promise<void>
  {
    const commandArgs = this.args(args);
    const openInput = this.openInput.bind(this);

    /** Forward cancellation and write the payload once the child process has started. */
    function sendInput(resolve: () => void, reject: (error: Error) => void)
    {
      const options = inputOptions(signal);
      const child = openInput(commandArgs, options);
      let error = '';
      /** Collect diagnostics across chunks for the caller if the command fails. */
      function recordError(chunk: Buffer)
      {
        error += chunk.toString();
      }
      /** Treat a successful exit as confirmation that kubectl accepted the operation. */
      function finished(code: number | null)
      {
        if (code === 0)
          resolve();
        else
          reject(new Error(`kubectl failed: ${error.trim()}`));
      }
      child.stderr.on('data', recordError);
      child.once('error', reject);
      child.stdin.once('error', reject);
      child.once('exit', finished);
      child.stdin.end(JSON.stringify(payload));
    }
    return new Promise(sendInput);
  }

  /** Allow a missing resource during provisioning and reject malformed responses. */
  private async get(kind: string, name: string): Promise<KubernetesResource | undefined>
  {
    const output = await this.run('get', `${kind}/${name}`, '--ignore-not-found', '-o', 'json');
    if (!output)
      return undefined;
    return readResource(output);
  }

  /** Create or reclaim a computer for this assistant and wait for its home volume. */
  async claim(name: string, assistantId: string): Promise<string>
  {
    const existing = await this.get('sandboxclaim', name);
    if (!existing)
    {
      const request = computerClaim(name, assistantId, this.pool, this.storage);
      await this.input(['create', '-f', '-'], request);
    }
    else if (kubernetesField(existing, 'metadata', 'labels', assistantLabel) !== assistantId)
    {
      throw new Error('Computer claim belongs to another assistant');
    }
    const deadline = Date.now() + claimTimeoutMs;
    while (Date.now() < deadline)
    {
      const claim = await this.get('sandboxclaim', name);
      const sandboxName = kubernetesField(claim, 'status', 'sandbox', 'name') ?? name;
      if (sandboxName !== name)
      {
        throw new Error('Computer claim has a different Sandbox name');
      }
      if (typeof sandboxName === 'string')
      {
        const sandbox = await this.get('sandbox', sandboxName);
        const uid = kubernetesField(sandbox, 'metadata', 'uid');
        if (sandbox && typeof uid === 'string' && await this.get('pvc', `home-${sandboxName}`))
        {
          await this.bindClaim(name, assistantId, claim, sandbox);
          return uid;
        }
      }
      await delay(pollIntervalMs);
    }
    throw new Error('Timed out waiting for Sandbox and PVC');
  }

  /** Ask admission whether this computer could restart without actually starting it. */
  private async isOutdated(name: string): Promise<boolean>
  {
    const patch = { spec: { operatingMode: SandboxMode.Running } };
    try
    {
      await this.run('patch', `sandbox/${name}`, '--type=merge', '--dry-run=server',
        '-p', JSON.stringify(patch));
      return false;
    }
    catch (error)
    {
      // Treat only admission refusal as drift. Network and RBAC errors need a retry.
      const policyName = `${this.namespace}-computer-sandbox`;
      if (error instanceof Error && error.message.includes(policyName)
        && error.message.includes('denied'))
      {
        return true;
      }
      throw error;
    }
  }

  /** Replace the suspended computer template only after verifying the retained home volume. */
  async upgrade(name: string, assistantId: string): Promise<void>
  {
    const sandbox = await this.get('sandbox', name);
    if (!sandbox)
      throw new Error('Computer Sandbox is missing');
    assertComputerLabels(sandbox, name, assistantId);
    if (!isFullySuspended(sandbox) || await this.get('pod', name))
    {
      throw new Error('Computer must be suspended with no Pod before upgrading');
    }
    const pvc = await this.get('pvc', `home-${name}`);
    assertHomeOwnership(pvc, sandbox, name);
    const template = await this.get('sandboxtemplate', this.pool);
    const podTemplate = checkedComputerTemplate(template, sandbox, name);
    const spec = kubernetesField(sandbox, 'spec');
    if (!isResource(spec))
      throw new Error('Invalid Sandbox spec');
    // Keep the resource version and all other fields from this read. Refuse a competing update.
    spec['podTemplate'] = podTemplate;
    await this.input(['replace', '-f', '-'], sandbox);
    this.forgetMode(name);
    this.delivered.delete(name);
  }

  /** Reconnect a retained sandbox to its new claim after checking both identity labels. */
  private async bindClaim(name: string, assistantId: string, claim: KubernetesResource | undefined,
    sandbox: KubernetesResource)
  {
    const uid = kubernetesField(claim, 'metadata', 'uid');
    if (typeof uid !== 'string')
      throw new Error('Claim has no UID');
    const owners = kubernetesField(sandbox, 'metadata', 'ownerReferences');
    const references: KubernetesValue[] = Array.isArray(owners) ? owners : [];
    /** Leave the retained computer untouched if the controller already owns it. */
    function ownsSandbox(owner: KubernetesValue)
    {
      return kubernetesField(owner, 'controller') === true && kubernetesField(owner, 'uid') === uid;
    }
    if (references.some(ownsSandbox))
      return;
    assertComputerLabels(sandbox, name, assistantId);

    /** Keep unrelated ownership records when a replacement claim takes control. */
    function keepOwner(owner: KubernetesValue)
    {
      return kubernetesField(owner, 'controller') !== true;
    }
    const ownerReferences = references.filter(keepOwner);
    const claimOwner = {
      apiVersion: claimApiVersion,
      kind: ResourceKind.Claim,
      name,
      uid,
      controller: true,
      blockOwnerDeletion: true,
    };
    ownerReferences.push(claimOwner);
    const resourceVersion = kubernetesField(sandbox, 'metadata', 'resourceVersion');
    const patch = { metadata: { resourceVersion, ownerReferences } };
    const args = ['patch', `sandbox/${name}`, '--type=merge', '-p', JSON.stringify(patch)];
    await this.input(args, {});
  }

  /** Read both bindings and the Pod that will receive the credential in one kubectl call. */
  async state(name: string, expectedReadyPodUid?: string): Promise<SandboxState | undefined>
  {
    const output = await this.run('get', `sandbox/${name}`, `sandboxclaim/${name}`, `pod/${name}`,
      '--ignore-not-found', '-o', 'json');
    if (!output)
      return undefined;
    const items = resourceItems(output);
    if (!items)
      throw new Error('Invalid Kubernetes bindings response');
    const sandbox = resourceOfKind(items, ResourceKind.Sandbox);
    if (!sandbox || !resourceOfKind(items, ResourceKind.Claim))
      return undefined;
    const uid = kubernetesField(sandbox, 'metadata', 'uid');
    if (typeof uid !== 'string')
      throw new Error('Sandbox has no UID');
    const pod = computerPod(items, name, uid);
    const podUid = kubernetesField(pod, 'metadata', 'uid');
    const ready = typeof podUid === 'string' && reportsReady(sandbox) && reportsReady(pod);
    const state: SandboxState = { uid, ready, suspended: isFullySuspended(sandbox) };
    if (typeof podUid === 'string')
      state.podUid = podUid;
    // A confirmed Running Pod keeps its current template until it is suspended.
    // An unchanged mode never needs a patch. Leave drift unknown until it can matter.
    const unchanged = ready && expectedReadyPodUid === podUid
      && this.modes.get(name) === SandboxMode.Running
      && kubernetesField(sandbox, 'spec', 'operatingMode') === SandboxMode.Running;
    if (!unchanged)
      state.outdated = await this.isOutdated(name);
    return state;
  }

  /** Send short-lived credentials to the computer and remember only confirmed delivery. */
  async credentials(name: string, token: IssuedToken, verifier?: object, force = false,
    signal?: AbortSignal): Promise<void>
  {
    const previous = this.delivered.get(name);
    if (!force && previous?.id === token.id && previous.expiresAt > Date.now() + refreshLeadMs)
      return;
    const command = ['exec', '-i', name, '-c', 'computer', '--',
      '/usr/bin/env', '-u', 'NODE_OPTIONS', '/usr/local/bin/node', '--disable-sigusr1',
      '--experimental-strip-types', '/app/src/install-credential.ts'];
    const delivery = { ...token, verifier };
    await this.input(command, delivery, signal);
    this.delivered.set(name, token);
  }

  /** Force the next mode request to reach Kubernetes after the computer changes. */
  forgetMode(name: string): void
  {
    this.modes.delete(name);
  }

  /** Avoid repeated mode changes while allowing retries when a reply was lost. */
  async mode(name: string, operatingMode: OperatingMode): Promise<void>
  {
    if (this.modes.get(name) === operatingMode)
      return;
    // Forget the old mode because a failed reply may still mean the patch was applied.
    this.modes.delete(name);
    const patch = { spec: { operatingMode } };
    const args = ['patch', `sandbox/${name}`, '--type=merge', '-p', JSON.stringify(patch)];
    await this.input(args, {});
    // Remember only successful patches so a failed request is retried.
    this.modes.set(name, operatingMode);
  }
}

/** Find a binding by kind because missing resources change the order of the results. */
function resourceOfKind(items: KubernetesValue[], kind: string): KubernetesResource | undefined
{
  for (const item of items)
  {
    if (isResource(item) && item['kind'] === kind)
      return item;
  }
  return undefined;
}

/** Match the exec target and its owner even when a replacement reuses the same Pod name. */
function computerPod(items: KubernetesValue[], name: string,
  sandboxUid: string): KubernetesResource | undefined
{
  for (const item of items)
  {
    if (!isResource(item) || item['kind'] !== ResourceKind.Pod)
      continue;
    if (kubernetesField(item, 'metadata', 'name') !== name)
      continue;
    const owners = _PodOwnerReferences.parse(kubernetesField(item, 'metadata', 'ownerReferences'));
    for (const owner of owners)
    {
      if (owner.uid === sandboxUid)
        return item;
    }
  }
  return undefined;
}

/** Keep a terminating Pod's identity for the old Pod check, but never mark it ready. */
function reportsReady(resource: KubernetesResource | undefined): boolean
{
  if (kubernetesField(resource, 'metadata', 'deletionTimestamp'))
    return false;
  const conditions = _ReadinessConditions.parse(kubernetesField(resource, 'status', 'conditions'));
  for (const condition of conditions)
  {
    if (condition.type === readyCondition)
      return condition.status === confirmed;
  }
  return false;
}

/** Check the assistant and computer together before reusing a retained sandbox. */
export function assertComputerLabels(sandbox: KubernetesResource, name: string,
  assistantId: string): void
{
  const labels = kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata', 'labels');
  if (kubernetesField(labels, assistantLabel) !== assistantId
    || kubernetesField(labels, computerLabel) !== name)
  {
    throw new Error('Retained Sandbox belongs to another computer or assistant');
  }
}

/** Wait for observed termination before allowing a template replacement. */
export function isFullySuspended(sandbox: KubernetesResource): boolean
{
  if (kubernetesField(sandbox, 'spec', 'operatingMode') !== SandboxMode.Suspended)
    return false;
  const conditions = kubernetesField(sandbox, 'status', 'conditions');
  if (!Array.isArray(conditions))
    return false;
  const generation = kubernetesField(sandbox, 'metadata', 'generation');
  /** Ignore termination reports left over from an earlier sandbox generation. */
  function confirmsNoPod(condition: KubernetesValue): boolean
  {
    return kubernetesField(condition, 'type') === SandboxMode.Suspended
      && kubernetesField(condition, 'status') === confirmed
      && kubernetesField(condition, 'reason') === podTerminated
      && kubernetesField(condition, 'observedGeneration') === generation;
  }
  return conditions.some(confirmsNoPod);
}

/** Refuse to reuse a home volume controlled by any other resource. */
export function assertHomeOwnership(pvc: KubernetesResource | undefined,
  sandbox: KubernetesResource, name: string): void
{
  if (!pvc || kubernetesField(pvc, 'metadata', 'labels', computerLabel) !== name)
  {
    throw new Error('Retained computer has no matching home volume');
  }
  const owners = kubernetesField(pvc, 'metadata', 'ownerReferences');
  /** Match the controller UID as well as its name in case a sandbox was recreated. */
  function ownsHome(owner: KubernetesValue): boolean
  {
    return kubernetesField(owner, 'kind') === ResourceKind.Sandbox
      && kubernetesField(owner, 'name') === name
      && kubernetesField(owner, 'uid') === kubernetesField(sandbox, 'metadata', 'uid')
      && kubernetesField(owner, 'controller') === true;
  }
  if (!Array.isArray(owners) || owners.length !== 1 || !owners.every(ownsHome))
  {
    throw new Error('Retained home volume belongs to another resource');
  }
}

/** Carry identity labels and the existing home volume into the new pod template. */
function checkedComputerTemplate(template: KubernetesResource | undefined,
  sandbox: KubernetesResource, name: string): KubernetesResource
{
  const podTemplate = structuredClone(kubernetesField(template, 'spec', 'podTemplate'));
  const spec = kubernetesField(podTemplate, 'spec');
  const volumes = kubernetesField(spec, 'volumes');
  const labels = kubernetesField(podTemplate, 'metadata', 'labels');
  if (!isResource(podTemplate) || !Array.isArray(volumes)
    || typeof labels !== 'object' || labels === null)
  {
    throw new Error('Checked computer template is missing');
  }
  // Preserve the controller's identity labels as well as the computer and assistant labels.
  const metadata = structuredClone(kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata'));
  if (metadata !== undefined)
    podTemplate['metadata'] = metadata;
  for (let index = 0; index < volumes.length; index++)
  {
    if (kubernetesField(volumes[index], 'name') === homeVolume)
    {
      volumes[index] = { name: homeVolume, persistentVolumeClaim: { claimName: `home-${name}` } };
    }
  }
  return podTemplate;
}
