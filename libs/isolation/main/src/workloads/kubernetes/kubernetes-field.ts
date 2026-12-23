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
const ownerText = z.string().optional().catch(undefined);
const ownerReference = z.object({
  uid: ownerText,
  kind: ownerText,
  apiVersion: ownerText,
  name: ownerText,
  controller: z.boolean().optional().catch(undefined),
}).catch({});

/**
 * Read only the owner fields that can prove a Pod's identity. Keep malformed entries
 * in place with no matching fields. A missing list cannot prove ownership.
 */
export const _PodOwnerReferences = z.array(ownerReference).catch([]);
