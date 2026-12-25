/** @file Use the release Computer image when adding a test driver to a disposable Pod. */

import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

/** Address Docker on the host uses for the development cluster's registry. */
const hostRegistry = '127.0.0.1:5001';

/** Address the cluster uses for the same registry. */
const podRegistry = 'k3d-ocn-registry:5000';

/** Name of the only container expected in the development Computer template. */
const computerName = 'computer';

// Keep the template's other fields, including its security settings and volume mounts.
const containerSchema = z.object({ name: z.literal(computerName), image: z.string() });
const containers = z.tuple([containerSchema.catchall(messageJsonSchema)]);
const podSpecFields = z.object({ containers });
const podSpec = podSpecFields.catchall(messageJsonSchema);
const podTemplateFields = z.object({ spec: podSpec });
const podTemplate = podTemplateFields.catchall(messageJsonSchema);
const templateSpecFields = z.object({ podTemplate });
const templateSpec = templateSpecFields.catchall(messageJsonSchema);
const templateSchemaFields = z.object({ spec: templateSpec });
const templateSchema = templateSchemaFields.catchall(messageJsonSchema);

/** Read a fresh template for each test and refuse to build from a tag or a different image. */
export async function computerTemplate()
{
  const url = new URL('../../../apps/computer/sandbox-template.json', import.meta.url);
  const text = await readFile(url, 'utf8');
  const template = templateSchema.parse(JSON.parse(text));
  const [computer] = template.spec.podTemplate.spec.containers;
  const prefix = podRegistry + '/opencrane/computer@sha256:';
  const digest = computer.image.slice(prefix.length);
  if (!computer.image.startsWith(prefix) || !/^[a-f0-9]{64}$/u.test(digest))
    throw new Error('Expected the pinned Computer image');

  const hostImage = computer.image.replace(podRegistry, hostRegistry);
  return { template, computer, hostImage };
}

/** Give Docker a local tag for a disposable test image in the development registry. */
export function fixtureImage(name: string, namespace: string): string
{
  return `${hostRegistry}/opencrane/${name}:${namespace}`;
}

/** Tell the Pod to pull the same image Docker pushed through the host port. */
export function podImage(hostImage: string): string
{
  return hostImage.replace(hostRegistry, podRegistry);
}
