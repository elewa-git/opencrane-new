/** @file Read the Kubernetes fields that identify a Pod and report when it is ready. */
import { z } from 'zod';

/** Read a nested Kubernetes field, returning undefined when an optional path is absent. */
export function kubernetesField(object: unknown, ...path: string[]): unknown {
  let current = object;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

// Treat an unusable field as missing. A bad UID must not hide a matching controller.
const fieldText = z.string().optional().catch(undefined);
const ownerReference = z.object({
  uid: fieldText,
  kind: fieldText,
  apiVersion: fieldText,
  name: fieldText,
  controller: z.boolean().optional().catch(undefined),
}).catch({});

/**
 * Read only the owner fields that can prove a Pod's identity. Keep malformed entries
 * in place with no matching fields. A missing list cannot prove ownership.
 */
export const _PodOwnerReferences = z.array(ownerReference).catch([]);

// Preserve the first Ready entry even if its status is invalid.
const readinessCondition = z.object({
  type: fieldText,
  status: fieldText,
}).catch({});

/** A resource cannot be ready without a list of conditions. */
export const _ReadinessConditions = z.array(readinessCondition).catch([]);
