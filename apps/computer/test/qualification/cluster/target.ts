/** @file Keep live image checks and host inspections on the same local k3d cluster. */

/** Use the standard devbox unless the caller names an isolated Computer cluster. */
const devbox = 'k3d-ocn';

/** Limit temporary clusters to the local Computer test prefix and a short unique suffix. */
const temporaryCluster = /^k3d-ocn-computer-[a-z0-9]{8}$/;

/** Refuse an unexpected context before creating a test namespace or inspecting its Docker node. */
export function qualificationNode(active: string, requested = devbox): string
{
  if (requested !== devbox && !temporaryCluster.test(requested))
    throw new Error('Computer checks require a local OpenCrane test cluster');
  if (active !== requested)
    throw new Error('The active Kubernetes context differs from the requested test cluster');
  return `${requested}-server-0`;
}
