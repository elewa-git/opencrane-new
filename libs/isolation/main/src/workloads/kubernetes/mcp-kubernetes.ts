/** @file Check the identity of a personal tool workload before Ops stops that run. */
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import type { z } from 'zod';

import type { McpInstanceState } from '@opencrane/projections/mcp-instances';

import { _PodOwnerReferences, kubernetesField } from './kubernetes-field.ts';

/** Withhold private command diagnostics when a personal tool workload cannot be checked. */
export const mcpCommandFailure = 'MCP Kubernetes operation failed';

const execFile = promisify(execFileCallback);
const commandLimits = { timeout: 10_000, maxBuffer: 2_000_000 };

/** Bound Kubernetes requests and withhold raw command errors from MCP callers. */
export async function kubectl(args: string[], input?: string): Promise<string>
{
  try {
    const pending = execFile('kubectl', args, commandLimits);
    pending.child.stdin?.end(input);
    const result = await pending;
    return result.stdout.trim();
  } catch {
    throw new Error(mcpCommandFailure);
  }
}
/** Fail closed when a workload lacks an identity or version needed for a safe stop. */
function metadata(object: unknown, key: string) {
  const result = kubernetesField(object, 'metadata', key);
  if (typeof result !== 'string' || !result) throw new Error('MCP workload identity mismatch');
  return result;
}
const instanceKey = 'opencrane.ai/mcp-instance';
const runKey = 'opencrane.ai/mcp-run';
const specKey = 'opencrane.ai/mcp-spec';
const stopKey = 'opencrane.ai/mcp-stop';

export class McpKubernetes {
  readonly namespace: string;
  readonly runner: typeof kubectl;
  /** Validate the namespace before using it in workload deletion paths. */
  constructor(namespace: string, runner = kubectl) {
    this.namespace = namespace;
    this.runner = runner;
    if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u.test(namespace)) {
      throw new Error('Invalid MCP Kubernetes namespace');
    }
  }
  /** Keep instance operations within the selected namespace and request timeout. */
  private async run(args: string[], input?: string) {
    try {
      return await this.runner(['--namespace', this.namespace, '--request-timeout=10s', ...args], input);
    } catch {
      throw new Error(mcpCommandFailure);
    }
  }
  /** Find every candidate workload and pod so a conflicting identity blocks the stop. */
  private async objects(state: McpInstanceState, name: string) {
    const output = await this.run(['get', 'statefulsets,pods', '-o', 'json']);
    let items: unknown;
    try {
      const parsed: unknown = JSON.parse(output);
      items = kubernetesField(parsed, 'items');
    } catch {
      throw new Error('Invalid MCP Kubernetes response');
    }
    if (!Array.isArray(items)) throw new Error('Invalid MCP Kubernetes response');
    /** Keep partial identity matches for inspection, including a renamed or relabelled pod. */
    function relevant(object: unknown) {
      const objectName = metadata(object, 'name');
      metadata(object, 'uid');
      metadata(object, 'resourceVersion');
      return objectName === name || objectName === `${name}-0` ||
        kubernetesField(object, 'metadata', 'uid') === state.podUid ||
        (kubernetesField(object, 'metadata', 'labels', instanceKey) === state.start.instanceId.slice(0, 32) &&
          kubernetesField(object, 'metadata', 'labels', runKey) === String(state.start.runGeneration));
    }
    const objects: unknown[] = items;
    return objects.filter(relevant);
  }
  /** Check the recorded instance, generation and spec before changing a StatefulSet. */
  private checkWorkload(object: unknown, state: McpInstanceState, name: string) {
    const start = state.start;
    const replicas = kubernetesField(object, 'spec', 'replicas');
    if (kubernetesField(object, 'apiVersion') !== 'apps/v1' || metadata(object, 'name') !== name ||
        kubernetesField(object, 'metadata', 'labels', instanceKey) !== start.instanceId.slice(0, 32) ||
        kubernetesField(object, 'metadata', 'labels', runKey) !== String(start.runGeneration) ||
        kubernetesField(object, 'metadata', 'annotations', instanceKey) !== start.instanceId ||
        kubernetesField(object, 'metadata', 'annotations', specKey) !== start.workloadSpecDigest ||
        (replicas !== 0 && replicas !== 1)) {
      throw new Error('MCP workload identity mismatch');
    }
  }
  /** Identify the expected StatefulSet controller by UID to detect replacements. */
  private controller(owners: z.infer<typeof _PodOwnerReferences>, name: string): string | undefined
  {
    for (const owner of owners)
    {
      if (owner.controller === true &&
          owner.kind === 'StatefulSet' &&
          owner.apiVersion === 'apps/v1' &&
          owner.name === name)
      {
        return owner.uid;
      }
    }
    return undefined;
  }
  /** Stop only the recorded run and wait for both the workload and its pod to disappear. */
  async stop(state: McpInstanceState, stopId: string): Promise<void> {
    const name = `mcp-${state.start.instanceId.slice(0, 32)}-${state.start.runGeneration}`;
    const deadline = performance.now() + 30_000;
    while (performance.now() < deadline) {
      const objects = await this.objects(state, name);
      if (objects.length === 0) return;
      let workload: unknown;
      let pod: unknown;
      for (const object of objects) {
        if (kubernetesField(object, 'kind') === 'StatefulSet' && workload === undefined) {
          this.checkWorkload(object, state, name);
          workload = object;
        } else if (kubernetesField(object, 'kind') === 'Pod' && pod === undefined &&
            metadata(object, 'uid') === state.podUid) {
          pod = object;
        } else {
          throw new Error('MCP workload identity mismatch');
        }
      }
      if (workload) await this.retire(workload, pod, name, stopId);
      await delay(100);
    }
    throw new Error('MCP Pod absence timed out');
  }
  /** Mark and scale down the workload before deleting its exact version after pod removal. */
  private async retire(workload: unknown, pod: unknown, name: string, stopId: string) {
    const uid = metadata(workload, 'uid');
    const resourceVersion = metadata(workload, 'resourceVersion');
    const marker = JSON.stringify([stopId, uid]);
    const marked = kubernetesField(workload, 'metadata', 'annotations', stopKey) === marker;
    // Require the saved Pod's controller, or our earlier atomic stop patch after a lost reply.
    const owners = _PodOwnerReferences.parse(kubernetesField(pod, 'metadata', 'ownerReferences'));
    if ((pod && this.controller(owners, name) !== uid) || (!pod && !marked)) {
      throw new Error('MCP workload identity mismatch');
    }
    if (!marked || kubernetesField(workload, 'spec', 'replicas') !== 0) {
      const patch = { metadata: { uid, resourceVersion, annotations: { [stopKey]: marker } },
        spec: { replicas: 0 } };
      await this.run(['patch', `statefulset/${name}`, '--type=merge', '-p', JSON.stringify(patch)]);
    } else if (!pod) {
      const path = `/apis/apps/v1/namespaces/${this.namespace}/statefulsets/${name}`;
      const options = { apiVersion: 'v1', kind: 'DeleteOptions',
        preconditions: { uid, resourceVersion }, propagationPolicy: 'Background' };
      await this.run(['delete', '--raw', path, '-f', '-'], JSON.stringify(options));
    }
  }
}
