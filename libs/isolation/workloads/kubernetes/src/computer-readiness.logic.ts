/** @file Tell from Kubernetes conditions whether a computer is ready or has fully stopped. */
import { _ReadinessConditions, kubernetesField } from './kubernetes-field.ts';
import { confirmed, SandboxMode } from './kubernetes-values.ts';
import type { KubernetesResource, KubernetesValue } from './kubernetes.types.ts';

/** Name the condition that reports a Sandbox or Pod as ready. */
const readyCondition = 'Ready';

/** Name the reason the controller gives once the Pod has gone. */
const podTerminated = 'PodTerminated';

/** Keep a terminating Pod's identity for the old Pod check, but never mark it ready. */
export function reportsReady(resource: KubernetesResource | undefined): boolean
{
  if (kubernetesField(resource, 'metadata', 'deletionTimestamp'))
    return false;
  const conditions = _ReadinessConditions.parse(kubernetesField(resource, 'status', 'conditions'));
  for (const condition of conditions)
  {
    if (condition.type === readyCondition)
      return condition.status === confirmed;
  }
  return false;
}

/** Wait for observed termination before allowing a template replacement. */
export function isFullySuspended(sandbox: KubernetesResource): boolean
{
  if (kubernetesField(sandbox, 'spec', 'operatingMode') !== SandboxMode.Suspended)
    return false;
  const conditions = kubernetesField(sandbox, 'status', 'conditions');
  if (!Array.isArray(conditions))
    return false;
  const generation = kubernetesField(sandbox, 'metadata', 'generation');
  /** Ignore termination reports left over from an earlier sandbox generation. */
  function confirmsNoPod(condition: KubernetesValue): boolean
  {
    return kubernetesField(condition, 'type') === SandboxMode.Suspended
      && kubernetesField(condition, 'status') === confirmed
      && kubernetesField(condition, 'reason') === podTerminated
      && kubernetesField(condition, 'observedGeneration') === generation;
  }
  return conditions.some(confirmsNoPod);
}
