/** @file Check the identity of a personal tool workload before Ops stops that run. */
import { setTimeout as delay } from 'node:timers/promises';

import { z } from 'zod';

import type { McpInstanceState } from '@opencrane/projections-tools-instances';

import {
  _PodOwnerReferences, isResource, kubernetesField, resourceItems,
} from './kubernetes-field.ts';
import { namespacePattern, pollIntervalMs, ResourceKind } from './kubernetes-values.ts';
import type { KubernetesResource, KubernetesValue, RunKubectl } from './kubernetes.types.ts';

/** Withhold private command diagnostics when a personal tool workload cannot be checked. */
export const mcpCommandFailure = 'MCP Kubernetes operation failed';

const workloadApi = 'apps/v1';
const stopTimeoutMs = 30_000;
const instancePrefixLength = 32;
const requestLimit = '--request-timeout=10s';
const invalidReply = 'Invalid MCP Kubernetes response';
const identityMismatch = 'MCP workload identity mismatch';
const text = z.string();
const identityText = text.min(1);
const identity = z.object({
  name: identityText,
  uid: identityText,
  resourceVersion: identityText,
});
const instanceKey = 'opencrane.ai/mcp-instance';
const runKey = 'opencrane.ai/mcp-run';
const specKey = 'opencrane.ai/mcp-spec';
const stopKey = 'opencrane.ai/mcp-stop';

/**
 * Require all identity fields, even on unrelated objects.
 * An incomplete entry might be the saved Pod under a different name.
 */
function metadata(object: KubernetesResource)
{
  const result = identity.safeParse(object['metadata']);
  if (!result.success)
    throw new Error(identityMismatch);
  return result.data;
}

/** Stop a personal tool server only in the namespace chosen by Ops. */
export class McpKubernetes
{
  /** Confine each lookup, patch and deletion to this installation. */
  readonly namespace: string;
  /** Let Ops start the command and apply its input and output limits. */
  readonly runner: RunKubectl;
  /** Validate the namespace before using it in workload deletion paths. */
  constructor(namespace: string, runner: RunKubectl)
  {
    this.namespace = namespace;
    this.runner = runner;
    if (!namespacePattern.test(namespace))
    {
      throw new Error('Invalid MCP Kubernetes namespace');
    }
  }

  /** Keep instance operations within the selected namespace and request timeout. */
  private async run(args: string[], input?: string)
  {
    try
    {
      const request = ['--namespace', this.namespace, requestLimit, ...args];
      return await this.runner(request, input);
    }
    catch
    {
      throw new Error(mcpCommandFailure);
    }
  }

  /** Find every candidate workload and pod so a conflicting identity blocks the stop. */
  private async objects(state: McpInstanceState, name: string)
  {
    const query = ['get', 'statefulsets,pods', '-o', 'json'];
    const output = await this.run(query);
    let items: KubernetesValue[] | undefined;
    try
    {
      items = resourceItems(output);
    }
    catch (cause)
    {
      throw new Error(invalidReply, { cause });
    }
    if (!items)
      throw new Error(invalidReply);
    /** Keep partial identity matches for inspection, including a renamed or relabelled pod. */
    function relevant(object: KubernetesResource): boolean
    {
      const { name: objectName, uid } = metadata(object);
      const prefix = state.start.instanceId.slice(0, instancePrefixLength);
      const run = String(state.start.runGeneration);
      return objectName === name || objectName === `${name}-0` ||
        uid === state.podUid ||
        (kubernetesField(object, 'metadata', 'labels', instanceKey) === prefix &&
          kubernetesField(object, 'metadata', 'labels', runKey) === run);
    }
    const candidates: KubernetesResource[] = [];
    for (const item of items)
    {
      if (!isResource(item))
        throw new Error(identityMismatch);
      if (relevant(item))
        candidates.push(item);
    }
    return candidates;
  }

  /** Check the recorded instance, generation and spec before changing a StatefulSet. */
  private checkWorkload(object: KubernetesResource, state: McpInstanceState, name: string)
  {
    const start = state.start;
    const replicas = kubernetesField(object, 'spec', 'replicas');
    const prefix = start.instanceId.slice(0, instancePrefixLength);
    if (kubernetesField(object, 'apiVersion') !== workloadApi || metadata(object).name !== name ||
        kubernetesField(object, 'metadata', 'labels', instanceKey) !== prefix ||
        kubernetesField(object, 'metadata', 'labels', runKey) !== String(start.runGeneration) ||
        kubernetesField(object, 'metadata', 'annotations', instanceKey) !== start.instanceId ||
        kubernetesField(object, 'metadata', 'annotations', specKey) !== start.workloadSpecDigest ||
        (replicas !== 0 && replicas !== 1))
    {
      throw new Error(identityMismatch);
    }
  }

  /** Identify the expected StatefulSet controller by UID to detect replacements. */
  private controller(owners: z.infer<typeof _PodOwnerReferences>, name: string): string | undefined
  {
    for (const owner of owners)
    {
      if (owner.controller === true &&
          owner.kind === ResourceKind.StatefulSet &&
          owner.apiVersion === workloadApi &&
          owner.name === name)
      {
        return owner.uid;
      }
    }
    return undefined;
  }

  /** Stop only the recorded run and wait for both the workload and its pod to disappear. */
  async stop(state: McpInstanceState, stopId: string): Promise<void>
  {
    const prefix = state.start.instanceId.slice(0, instancePrefixLength);
    const name = `mcp-${prefix}-${state.start.runGeneration}`;
    const deadline = performance.now() + stopTimeoutMs;
    while (performance.now() < deadline)
    {
      const objects = await this.objects(state, name);
      if (objects.length === 0)
        return;
      let workload: KubernetesResource | undefined;
      let pod: KubernetesResource | undefined;
      for (const object of objects)
      {
        const kind = object['kind'];
        if (kind === ResourceKind.StatefulSet && workload === undefined)
        {
          this.checkWorkload(object, state, name);
          workload = object;
        }
        else if (kind === ResourceKind.Pod && pod === undefined &&
          metadata(object).uid === state.podUid)
        {
          pod = object;
        }
        else
        {
          throw new Error(identityMismatch);
        }
      }
      if (workload)
        await this.retire(workload, pod, name, stopId);
      await delay(pollIntervalMs);
    }
    throw new Error('MCP Pod absence timed out');
  }

  /** Mark and scale down the workload before deleting its exact version after pod removal. */
  private async retire(workload: KubernetesResource, pod: KubernetesResource | undefined,
    name: string, stopId: string)
  {
    const { uid, resourceVersion } = metadata(workload);
    const marker = JSON.stringify([stopId, uid]);
    const marked = kubernetesField(workload, 'metadata', 'annotations', stopKey) === marker;
    // Require the saved Pod's controller, or our earlier atomic stop patch after a lost reply.
    const owners = _PodOwnerReferences.parse(kubernetesField(pod, 'metadata', 'ownerReferences'));
    if ((pod && this.controller(owners, name) !== uid) || (!pod && !marked))
    {
      throw new Error(identityMismatch);
    }
    if (!marked || kubernetesField(workload, 'spec', 'replicas') !== 0)
    {
      const patch = { metadata: { uid, resourceVersion, annotations: { [stopKey]: marker } },
        spec: { replicas: 0 } };
      const request = ['patch', `statefulset/${name}`, '--type=merge', '-p', JSON.stringify(patch)];
      await this.run(request);
    }
    else if (!pod)
    {
      const path = `/apis/${workloadApi}/namespaces/${this.namespace}/statefulsets/${name}`;
      const options = { apiVersion: 'v1', kind: ResourceKind.DeleteOptions,
        preconditions: { uid, resourceVersion }, propagationPolicy: 'Background' };
      const request = ['delete', '--raw', path, '-f', '-'];
      await this.run(request, JSON.stringify(options));
    }
  }
}
