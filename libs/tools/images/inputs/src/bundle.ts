/** @file Load only the bounded manifest, configuration and layers of the authorised image. */
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { Inputs } from '@opencrane/tools-images-contracts/scan';
import {
  blob, blobPrefix, digest, imageConfigSchema, manifestSchema,
  maximumDescriptorBytes, maximumImageBytes, maximumLayerBytes,
} from '@opencrane/tools-images-contracts/settings';
import type { Attempt, Configuration } from '@opencrane/tools-images-contracts/settings/types';

import { requireInput } from './operator.ts';

type PreparedImage = Awaited<ReturnType<Inputs['prepareImage']>>;

/** Read a file only after checking its size against the permitted limit. */
export async function boundedFile(path: string, maximum: number)
{
  const details = await stat(path);
  requireInput(details.isFile() && details.size <= maximum);
  return readFile(path);
}

/** Select the local image directory for this silo and digest. */
export function bundlePath(config: Configuration, attempt: Attempt)
{
  requireInput(attempt.silo === config.silo && digest.test(attempt.imageDigest) &&
    recordIdPattern.test(attempt.serverId));
  return join(config.bundleDirectory, config.silo, attempt.imageDigest);
}

/** Supply the same manifest to the worker and to the publisher check. */
export function readManifest(directory: string)
{
  const path = join(directory, 'manifest.json');
  return boundedFile(path, maximumDescriptorBytes);
}

/** Read an image file by its digest after checking its name. */
export function readBlob(directory: string, name: string)
{
  requireInput(blob.test(name));
  const fileName = name.slice(blobPrefix.length);
  const path = join(directory, 'blobs', fileName);
  return boundedFile(path, maximumLayerBytes);
}

/** Read the bounded manifest and layers for this specific scan attempt. */
export async function prepareImage(config: Configuration, attempt: Attempt): Promise<PreparedImage>
{
  const directory = bundlePath(config, attempt);
  const manifest = await readManifest(directory);
  const configPath = join(directory, 'config.json');
  const configBytes = await boundedFile(configPath, maximumDescriptorBytes);
  const manifestText = manifest.toString();
  const descriptor = manifestSchema.parse(JSON.parse(manifestText));
  const configText = configBytes.toString();
  const imageConfig = imageConfigSchema.parse(JSON.parse(configText));
  const uncompressed = imageConfig.rootfs.diff_ids;
  requireInput(uncompressed.length === descriptor.layers.length);
  let total = 0;
  const layers: PreparedImage['layers'] = [];
  for (const [index, layer] of descriptor.layers.entries())
  {
    requireInput(layer.size <= maximumLayerBytes);
    const bytes = await readBlob(directory, layer.digest);
    total += bytes.length;
    requireInput(total <= maximumImageBytes);
    const input = {
      bytes, digest: layer.digest, mediaType: layer.mediaType, diffId: uncompressed[index],
    };
    layers.push(input);
  }
  return { ...attempt, manifest, config: configBytes, layers };
}
