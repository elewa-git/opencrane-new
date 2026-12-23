/** Read a nested Kubernetes field, returning undefined when an optional path is absent. */
export function kubernetesField(object: unknown, ...path: string[]): unknown {
  let current = object;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

/** Check the field is an array. The caller still needs to verify each owner's identity. */
export function _IsArrayField(value: unknown): value is readonly unknown[]
{
  return Array.isArray(value);
}
