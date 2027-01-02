/** @file Describe Secrets that the package installer creates before a Helm operation. */

const apiVersion = 'v1';
const resource = 'Secret';

/** Keep the existing Secret intact when a scanner update or key check setup is interrupted. */
export function immutableSecret(name: string, data: Record<string, string>)
{
  return { apiVersion, kind: resource, metadata: { name }, immutable: true, data } as const;
}
