/** @file Read the Kubernetes fields that identify a Pod and report when it is ready. */
import { z } from 'zod';

import type { KubernetesResource, KubernetesValue } from './kubernetes.types.ts';

// The controller can add fields that must survive a template replacement.
const document = z.custom<object>(z.util.isPlainObject);
const resource = z.record(z.string(), z.json());
const resourceList = z.object({ items: z.array(z.json()) });

/** Keep the original keys when replacing a controller's resource, including opaque label names. */
function hasResourceFields(value: object): value is KubernetesResource
{
  return resource.safeParse(value).success;
}

/** Reject a primitive or list where kubectl promised one resource. */
export function readResource(output: string): KubernetesResource
{
  const result = document.safeParse(JSON.parse(output));
  if (!result.success || !hasResourceFields(result.data))
    throw new Error('Invalid Kubernetes response');
  return result.data;
}

/** Keep each list entry in order, including malformed identities that must prevent a stop. */
export function resourceItems(output: string): KubernetesValue[] | undefined
{
  const parsed = resourceList.safeParse(JSON.parse(output));
  return parsed.data?.items;
}

/** Identify an object in a validated reply before reading fields or updating a template. */
export function isResource(value: KubernetesValue | undefined): value is KubernetesResource
{
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Read a nested Kubernetes field, returning undefined when an optional path is absent. */
export function kubernetesField(value: KubernetesValue | undefined,
  ...path: string[]): KubernetesValue | undefined
{
  let current = value;
  for (const key of path)
  {
    if (!isResource(current))
      return undefined;
    current = current[key];
  }
  return current;
}

// Treat an unusable field as missing. A bad UID must not hide a matching controller.
const fieldText = z.catch(z.optional(z.string()), undefined);
const ownerFields = z.object({
  uid: fieldText,
  kind: fieldText,
  apiVersion: fieldText,
  name: fieldText,
  controller: z.catch(z.optional(z.boolean()), undefined),
});
const ownerReference = ownerFields.catch({});

/**
 * Read only the owner fields that can prove a Pod's identity. Keep malformed entries
 * in place with no matching fields. A missing list cannot prove ownership.
 */
export const _PodOwnerReferences = z.catch(z.array(ownerReference), []);

// Preserve the first Ready entry even if its status is invalid.
const conditionFields = z.object({
  type: fieldText,
  status: fieldText,
});
const readinessCondition = conditionFields.catch({});

/** A resource cannot be ready without a list of conditions. */
export const _ReadinessConditions = z.catch(z.array(readinessCondition), []);
