import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { z } from 'zod';

const podSchema = z.object({
  containers: z.array(z.object({
    securityContext: z.object({ readOnlyRootFilesystem: z.boolean() }),
    volumeMounts: z.array(z.object({ name: z.string(), mountPath: z.string() })),
  })),
  volumes: z.array(z.object({
    name: z.string(),
    emptyDir: z.object({ medium: z.string().optional(), sizeLimit: z.string().optional() }),
  })),
});
const templateSchema = z.object({
  spec: z.object({ podTemplate: z.object({ spec: podSchema }) }),
});

function keepsWebExchangeWritable() {
  const contents = readFileSync('apps/computer/sandbox-template.json', 'utf8');
  const template = templateSchema.parse(JSON.parse(contents));
  const pod = template.spec.podTemplate.spec;
  const computer = pod.containers[0]!;
  expect(computer.securityContext.readOnlyRootFilesystem).toBe(true);
  const expectedMount = { name: 'web', mountPath: '/run/computer-web' };
  expect(computer.volumeMounts).toContainEqual(expectedMount);
  const expectedVolume = { name: 'web', emptyDir: { medium: 'Memory', sizeLimit: '8Mi' } };
  expect(pod.volumes).toContainEqual(expectedVolume);
}

it('gives the supervised web exchange writable storage with a read-only root',
  keepsWebExchangeWritable);
