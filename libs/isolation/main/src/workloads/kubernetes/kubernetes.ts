/** @file Check assistant computer ownership and prepare the commands Server and Ops run. */
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import type { IssuedToken } from '@opencrane/auth/tokens';

import { _PodOwnerReferences, _ReadinessConditions, kubernetesField } from './kubernetes-field.ts';

const commandTimeoutMs = 30_000;
const queryLimits = { timeout: commandTimeoutMs, maxBuffer: 2_000_000 };
type Resource = object;
type QueryResult = { stdout: string };
type InputProcess = ChildProcessByStdio<Writable, null, Readable>;

/** Forward cancellation and stop a stalled write without exposing private data on stdout. */
function inputOptions(signal?: AbortSignal)
{
  const stdio: ['pipe', 'ignore', 'pipe'] = ['pipe', 'ignore', 'pipe'];
  return { stdio, signal, timeout: commandTimeoutMs, killSignal: 'SIGKILL' } as const;
}

/** Describe the current Sandbox and any running Pod that belongs to it. */
export interface SandboxState
{
  /** Identify the Sandbox independently of its reusable name. */
  uid: string;
  /** Confirm that both the Sandbox and the matching Pod report readiness. */
  ready: boolean;
  /** Confirm that the Pod has stopped for the current Sandbox generation. */
  suspended: boolean;
  /** Record whether restarting the current template would fail admission, if checked. */
  outdated?: boolean;
  /** Identify the Pod generation that may receive a credential. */
  podUid?: string;
}

/** Read computer identity and deliver short-lived grants through authenticated Pod exec. */
export abstract class SandboxClient
{
  private readonly modes = new Map<string, 'Running' | 'Suspended'>();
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
  protected abstract openInput(args: string[], options: ReturnType<typeof inputOptions>): InputProcess;

  /** Bind lifecycle commands to the configured cluster and computer namespace. */
  constructor(kubeconfig: string, namespace: string, pool = 'computer', storage = '10Gi') {
    this.kubeconfig = kubeconfig;
    this.namespace = namespace;
    this.pool = pool;
    this.storage = storage;
    if (!kubeconfig || !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u.test(namespace)) {
      throw new Error('Invalid Kubernetes lifecycle configuration');
    }
  }

  /** Supply the same cluster and namespace to both read and write commands. */
  private args(args: string[]) {
    return ['--kubeconfig', this.kubeconfig, '--namespace', this.namespace, ...args];
  }

  /** Bound the time and output of each kubectl query so a stalled request can be retried. */
  private async run(...args: string[]): Promise<string>
  {
    const response = await this.query(this.args(args), queryLimits);
    return response.stdout.trim();
  }

  /** Pass JSON through standard input to keep credentials out of command arguments. */
  private input(args: string[], object: Resource, signal?: AbortSignal): Promise<void>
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
      child.stdin.end(JSON.stringify(object));
    }
    return new Promise(sendInput);
  }

  /** Allow a missing resource during provisioning and reject malformed responses. */
  private async get(kind: string, name: string): Promise<Resource | undefined> {
    const output = await this.run('get', `${kind}/${name}`, '--ignore-not-found', '-o', 'json');
    if (!output) return undefined;
    const parsed: unknown = JSON.parse(output);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Invalid Kubernetes response');
    return parsed;
  }

  /** Create or reclaim a computer for this assistant and wait for its home volume. */
  async claim(name: string, assistantId: string): Promise<string> {
    const existing = await this.get('sandboxclaim', name);
    if (!existing) {
      await this.input(['create', '-f', '-'], {
        apiVersion: 'extensions.agents.x-k8s.io/v1beta1', kind: 'SandboxClaim',
        metadata: { name, labels: { 'sandbox.users.io/computer': name, 'sandbox.users.io/assistant': assistantId } },
        spec: { warmPoolRef: { name: this.pool }, lifecycle: { shutdownPolicy: 'Retain' },
          additionalPodMetadata: { labels: { 'sandbox.users.io/computer': name, 'sandbox.users.io/assistant': assistantId } },
          volumeClaimTemplates: [{ metadata: { name: 'home', labels: { 'sandbox.users.io/computer': name } },
            spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: this.storage } } } }] },
      });
    } else if (kubernetesField(existing, 'metadata', 'labels', 'sandbox.users.io/assistant') !== assistantId) {
      throw new Error('Computer claim belongs to another assistant');
    }
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const claim = await this.get('sandboxclaim', name);
      const sandboxName = kubernetesField(claim, 'status', 'sandbox', 'name') ?? name;
      if (sandboxName !== name) {
        throw new Error('Computer claim has a different Sandbox name');
      }
      if (typeof sandboxName === 'string') {
        const sandbox = await this.get('sandbox', sandboxName);
        const uid = kubernetesField(sandbox, 'metadata', 'uid');
        if (typeof uid === 'string' && await this.get('pvc', `home-${sandboxName}`)) {
          await this.bindClaim(name, assistantId, claim, sandbox);
          return uid;
        }
      }
      await delay(100);
    }
    throw new Error('Timed out waiting for Sandbox and PVC');
  }

  /** Ask admission whether this computer could restart without actually starting it. */
  private async isOutdated(name: string): Promise<boolean> {
    const patch = { spec: { operatingMode: 'Running' } };
    try {
      await this.run('patch', `sandbox/${name}`, '--type=merge', '--dry-run=server',
        '-p', JSON.stringify(patch));
      return false;
    } catch (error) {
      // Treat only admission refusal as drift. Network and RBAC errors need a retry.
      const policyName = `${this.namespace}-computer-sandbox`;
      if (error instanceof Error && error.message.includes(policyName)
        && error.message.includes('denied')) {
        return true;
      }
      throw error;
    }
  }

  /** Replace the suspended computer template only after verifying the retained home volume. */
  async upgrade(name: string, assistantId: string): Promise<void> {
    const sandbox = await this.get('sandbox', name);
    if (!sandbox) throw new Error('Computer Sandbox is missing');
    assertComputerLabels(sandbox, name, assistantId);
    if (!isFullySuspended(sandbox) || await this.get('pod', name)) {
      throw new Error('Computer must be suspended with no Pod before upgrading');
    }
    const pvc = await this.get('pvc', `home-${name}`);
    assertHomeOwnership(pvc, sandbox, name);
    const template = await this.get('sandboxtemplate', this.pool);
    const podTemplate = checkedComputerTemplate(template, sandbox, name);
    const spec = kubernetesField(sandbox, 'spec');
    if (typeof spec !== 'object' || spec === null) throw new Error('Invalid Sandbox spec');
    // Keep the resource version and all other fields from this read. Refuse a competing update.
    Reflect.set(spec, 'podTemplate', podTemplate);
    await this.input(['replace', '-f', '-'], sandbox);
    this.forgetMode(name);
    this.delivered.delete(name);
  }

  /** Reconnect a retained sandbox to its new claim after checking both identity labels. */
  private async bindClaim(name: string, assistantId: string, claim: unknown, sandbox: unknown) {
    const uid = kubernetesField(claim, 'metadata', 'uid');
    if (typeof uid !== 'string') throw new Error('Claim has no UID');
    const owners = kubernetesField(sandbox, 'metadata', 'ownerReferences');
    const references: unknown[] = Array.isArray(owners) ? owners : [];
    if (references.some(owner => kubernetesField(owner, 'controller') === true && kubernetesField(owner, 'uid') === uid)) return;
    if (kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata', 'labels', 'sandbox.users.io/assistant') !== assistantId
      || kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata', 'labels', 'sandbox.users.io/computer') !== name) {
      throw new Error('Retained Sandbox belongs to another computer or assistant');
    }
    // A recreated claim must own its retained Sandbox before the controller can bind it.
    await this.input(['patch', `sandbox/${name}`, '--type=merge', '-p', JSON.stringify({ metadata: {
      resourceVersion: kubernetesField(sandbox, 'metadata', 'resourceVersion'),
      ownerReferences: [...references.filter(owner => kubernetesField(owner, 'controller') !== true), {
        apiVersion: 'extensions.agents.x-k8s.io/v1beta1', kind: 'SandboxClaim', name, uid,
        controller: true, blockOwnerDeletion: true,
      }],
    } })], {});
  }

  /** Read both bindings and the Pod that will receive the credential in one kubectl call. */
  async state(name: string, expectedReadyPodUid?: string): Promise<SandboxState | undefined> {
    const output = await this.run('get', `sandbox/${name}`, `sandboxclaim/${name}`, `pod/${name}`,
      '--ignore-not-found', '-o', 'json');
    if (!output) return undefined;
    const resources: unknown = JSON.parse(output);
    const items = kubernetesField(resources, 'items');
    if (!Array.isArray(items)) throw new Error('Invalid Kubernetes bindings response');
    const sandbox = resourceOfKind(items, 'Sandbox');
    if (!sandbox || !resourceOfKind(items, 'SandboxClaim')) return undefined;
    const uid = kubernetesField(sandbox, 'metadata', 'uid');
    if (typeof uid !== 'string') throw new Error('Sandbox has no UID');
    const pod = computerPod(items, name, uid);
    const podUid = kubernetesField(pod, 'metadata', 'uid');
    const ready = typeof podUid === 'string' && reportsReady(sandbox) && reportsReady(pod);
    const state: SandboxState = { uid, ready, suspended: isFullySuspended(sandbox) };
    if (typeof podUid === 'string') state.podUid = podUid;
    // A confirmed Running Pod keeps its current template until it is suspended.
    // An unchanged mode never needs a patch. Leave drift unknown until it can matter.
    const unchanged = ready && expectedReadyPodUid === podUid
      && this.modes.get(name) === 'Running'
      && kubernetesField(sandbox, 'spec', 'operatingMode') === 'Running';
    if (!unchanged) state.outdated = await this.isOutdated(name);
    return state;
  }

  /** Send short-lived credentials to the computer and remember only confirmed delivery. */
  async credentials(name: string, token: IssuedToken, verifier?: object, force = false,
    signal?: AbortSignal): Promise<void> {
    const previous = this.delivered.get(name);
    if (!force && previous?.id === token.id && previous.expiresAt > Date.now() + 60_000) return;
    const command = ['exec', '-i', name, '-c', 'computer', '--',
      '/usr/bin/env', '-u', 'NODE_OPTIONS', '/usr/local/bin/node', '--disable-sigusr1',
      '--experimental-strip-types', '/app/src/install-credential.ts'];
    const delivery = { ...token, verifier };
    await this.input(command, delivery, signal);
    this.delivered.set(name, token);
  }

  /** Force the next mode request to reach Kubernetes after the computer changes. */
  forgetMode(name: string): void {
    this.modes.delete(name);
  }

  /** Avoid repeated mode changes while allowing retries when a reply was lost. */
  async mode(name: string, operatingMode: 'Running' | 'Suspended'): Promise<void> {
    if (this.modes.get(name) === operatingMode) return;
    // Forget the old mode because a failed reply may still mean the patch was applied.
    this.modes.delete(name);
    await this.input(['patch', `sandbox/${name}`, '--type=merge', '-p', JSON.stringify({ spec: { operatingMode } })], {});
    // Remember only successful patches so a failed request is retried.
    this.modes.set(name, operatingMode);
  }
}

/** Find a binding by kind because missing resources change the order of the results. */
function resourceOfKind(items: unknown[], kind: string): unknown {
  for (const item of items) {
    if (kubernetesField(item, 'kind') === kind) return item;
  }
  return undefined;
}

/** Match the exec target and its owner even when a replacement reuses the same Pod name. */
function computerPod(items: unknown[], name: string, sandboxUid: string): unknown
{
  for (const item of items)
  {
    if (kubernetesField(item, 'kind') !== 'Pod')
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
function reportsReady(resource: unknown): boolean {
  if (kubernetesField(resource, 'metadata', 'deletionTimestamp'))
    return false;
  const conditions = _ReadinessConditions.parse(kubernetesField(resource, 'status', 'conditions'));
  for (const condition of conditions)
  {
    if (condition.type === 'Ready')
      return condition.status === 'True';
  }
  return false;
}

/** Check the assistant and computer together before reusing a retained sandbox. */
export function assertComputerLabels(sandbox: unknown, name: string, assistantId: string): void {
  const labels = kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata', 'labels');
  if (kubernetesField(labels, 'sandbox.users.io/assistant') !== assistantId
    || kubernetesField(labels, 'sandbox.users.io/computer') !== name) {
    throw new Error('Retained Sandbox belongs to another computer or assistant');
  }
}

/** Wait for observed termination before allowing a template replacement. */
export function isFullySuspended(sandbox: unknown): boolean {
  if (kubernetesField(sandbox, 'spec', 'operatingMode') !== 'Suspended') return false;
  const conditions = kubernetesField(sandbox, 'status', 'conditions');
  if (!Array.isArray(conditions)) return false;
  /** Ignore termination reports left over from an earlier sandbox generation. */
  function confirmsNoPod(condition: unknown): boolean {
    return kubernetesField(condition, 'type') === 'Suspended' && kubernetesField(condition, 'status') === 'True'
      && kubernetesField(condition, 'reason') === 'PodTerminated'
      && kubernetesField(condition, 'observedGeneration') === kubernetesField(sandbox, 'metadata', 'generation');
  }
  return conditions.some(confirmsNoPod);
}

/** Refuse to reuse a home volume controlled by any other resource. */
export function assertHomeOwnership(pvc: unknown, sandbox: unknown, name: string): void {
  if (!pvc || kubernetesField(pvc, 'metadata', 'labels', 'sandbox.users.io/computer') !== name) {
    throw new Error('Retained computer has no matching home volume');
  }
  const owners = kubernetesField(pvc, 'metadata', 'ownerReferences');
  /** Match the controller UID as well as its name in case a sandbox was recreated. */
  function ownsHome(owner: unknown): boolean {
    return kubernetesField(owner, 'kind') === 'Sandbox' && kubernetesField(owner, 'name') === name
      && kubernetesField(owner, 'uid') === kubernetesField(sandbox, 'metadata', 'uid')
      && kubernetesField(owner, 'controller') === true;
  }
  if (!Array.isArray(owners) || owners.length !== 1 || !owners.every(ownsHome)) {
    throw new Error('Retained home volume belongs to another resource');
  }
}

/** Carry identity labels and the existing home volume into the new pod template. */
function checkedComputerTemplate(template: unknown, sandbox: unknown, name: string): object {
  const podTemplate = structuredClone(kubernetesField(template, 'spec', 'podTemplate'));
  const spec = kubernetesField(podTemplate, 'spec');
  const volumes = kubernetesField(spec, 'volumes');
  const labels = kubernetesField(podTemplate, 'metadata', 'labels');
  if (typeof podTemplate !== 'object' || podTemplate === null || !Array.isArray(volumes)
    || typeof labels !== 'object' || labels === null) {
    throw new Error('Checked computer template is missing');
  }
  // Preserve the controller's identity labels as well as the computer and assistant labels.
  const metadata = structuredClone(kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata'));
  Reflect.set(podTemplate, 'metadata', metadata);
  for (let index = 0; index < volumes.length; index++) {
    if (kubernetesField(volumes[index], 'name') === 'home') {
      volumes[index] = { name: 'home', persistentVolumeClaim: { claimName: `home-${name}` } };
    }
  }
  return podTemplate;
}
