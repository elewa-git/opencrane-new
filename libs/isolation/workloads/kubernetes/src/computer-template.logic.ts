/** @file Build the claim for a new computer and the updated Pod template for a paused one. */
import { isResource, kubernetesField } from './kubernetes-field.ts';
import {
  assistantLabel, claimApiVersion, computerLabel, homeVolume, ResourceKind,
} from './kubernetes-values.ts';
import type { KubernetesResource } from './kubernetes.types.ts';

/**
 * Keep identity labels on both the claim and the Pod.
 * Retain a separate home volume when the Pod stops.
 */
export function computerClaim(name: string, assistantId: string, pool: string, storage: string)
{
  const labels = { [computerLabel]: name, [assistantLabel]: assistantId };
  const volume = {
    metadata: { name: homeVolume, labels: { [computerLabel]: name } },
    spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage } } },
  };
  const spec = {
    warmPoolRef: { name: pool },
    lifecycle: { shutdownPolicy: 'Retain' },
    additionalPodMetadata: { labels },
    volumeClaimTemplates: [volume],
  };
  return { apiVersion: claimApiVersion, kind: ResourceKind.Claim, metadata: { name, labels }, spec };
}

/** Carry identity labels and the existing home volume into the new pod template. */
export function checkedComputerTemplate(template: KubernetesResource | undefined,
  sandbox: KubernetesResource, name: string): KubernetesResource
{
  const podTemplate = structuredClone(kubernetesField(template, 'spec', 'podTemplate'));
  const spec = kubernetesField(podTemplate, 'spec');
  const volumes = kubernetesField(spec, 'volumes');
  const labels = kubernetesField(podTemplate, 'metadata', 'labels');
  if (!isResource(podTemplate) || !Array.isArray(volumes)
    || typeof labels !== 'object' || labels === null)
  {
    throw new Error('Checked computer template is missing');
  }
  // Preserve the controller's identity labels as well as the computer and assistant labels.
  const metadata = structuredClone(kubernetesField(sandbox, 'spec', 'podTemplate', 'metadata'));
  if (metadata !== undefined)
    podTemplate['metadata'] = metadata;
  for (let index = 0; index < volumes.length; index++)
  {
    if (kubernetesField(volumes[index], 'name') === homeVolume)
    {
      volumes[index] = { name: homeVolume, persistentVolumeClaim: { claimName: `home-${name}` } };
    }
  }
  return podTemplate;
}
