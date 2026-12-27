/** @file Check that a Sandbox, its Pod and its home volume belong to the expected computer. */
import { _PodOwnerReferences, isResource, kubernetesField } from './kubernetes-field.ts';
import { assistantLabel, computerLabel, ResourceKind } from './kubernetes-values.ts';
import type { KubernetesResource, KubernetesValue } from './kubernetes.types.ts';

/** Find a binding by kind because missing resources change the order of the results. */
export function resourceOfKind(items: KubernetesValue[], kind: string): KubernetesResource | undefined
{
  for (const item of items)
  {
    if (isResource(item) && item['kind'] === kind)
      return item;
  }
  return undefined;
}

/** Match the exec target and its owner even when a replacement reuses the same Pod name. */
export function computerPod(items: KubernetesValue[], name: string,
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
