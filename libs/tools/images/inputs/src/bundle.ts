/** @file Load only the bounded manifest, configuration and layers of the authorised image. */
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { Inputs } from '@opencrane/tools-images-contracts/scan';
import {
  digest, blob, manifestSchema, imageConfigSchema,
} from '@opencrane/tools-images-contracts/settings';
import type { Attempt, Configuration } from '@opencrane/tools-images-contracts/settings/types';

import { requireInput } from './operator.ts';

type PreparedImage = Awaited<ReturnType<Inputs['prepareImage']>>;

/** Read a file only after checking its size against the permitted limit. */
async function boundedFile(path: string, maximum: number) {
  const details = await stat(path);
  requireInput(details.isFile() && details.size <= maximum);
  return readFile(path);
}

/** Select the local image directory for this silo and digest. */
function bundlePath(config: Configuration, attempt: Attempt) {
  requireInput(attempt.silo === config.silo && digest.test(attempt.imageDigest) &&
    recordIdPattern.test(attempt.serverId));
  return join(config.bundleDirectory, config.silo, attempt.imageDigest);
}

/** Read the bounded manifest and layers for this specific scan attempt. */
async function prepareImage(config: Configuration, attempt: Attempt) {
  const directory = bundlePath(config, attempt);
  const manifest = await boundedFile(join(directory, 'manifest.json'), 1024 * 1024);
  const configBytes = await boundedFile(join(directory, 'config.json'), 1024 * 1024);
  const descriptor = manifestSchema.parse(JSON.parse(manifest.toString()));
  const imageConfig = imageConfigSchema.parse(JSON.parse(configBytes.toString()));
  requireInput(
    imageConfig.rootfs.diff_ids.length === descriptor.layers.length);
  let total = 0;
  const layers: PreparedImage['layers'] = [];
  for (let index = 0; index < descriptor.layers.length; index++) {
    const layer = descriptor.layers[index]!;
    requireInput(blob.test(layer.digest) && layer.size <= 32 * 1024 * 1024);
    const bytes = await boundedFile(join(directory, 'blobs', layer.digest.slice(7)),
      32 * 1024 * 1024);
    total += bytes.length;
    requireInput(total <= 128 * 1024 * 1024);
    layers.push({ bytes, digest: layer.digest, mediaType: layer.mediaType,
      diffId: imageConfig.rootfs.diff_ids[index] });
  }
  return { ...attempt, manifest, config: configBytes, layers };
}

export { boundedFile, bundlePath, prepareImage };
