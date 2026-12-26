/** @file Exercise the worker's local file limits without starting an external scanner. */
import { deepStrictEqual, notStrictEqual, rejects } from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { it } from 'vitest';

import type { Attempt, Configuration } from '@opencrane/tools-images-contracts/settings/types';

import { boundedFile, prepareImage } from '../src/bundle.ts';
import { configuration, scannerReady } from '../src/operator.ts';

const cleanup = { recursive: true, force: true };
const refusal = { message: 'Trusted image inputs unavailable' };
const digest = 'a'.repeat(64);
const blob = `sha256:${digest}`;
const attempt: Attempt = {
  silo: 'north', serverId: 'local', imageDigest: digest, attemptId: 1, platform: 'linux/amd64',
};

function localBundle()
{
  const prefix = join(tmpdir(), 'hosted-tool-bundle-');
  return mkdtemp(prefix);
}

function settings(directory: string): Configuration
{
  return {
    silo: attempt.silo,
    bundleDirectory: directory,
    trust: { version: 1, repository: 'example.org/registry', publicKey: 'public', revoked: false },
    scanner: {
      url: 'https://scanner/scan/image-part',
      caFile: join(directory, 'ca'),
      privateKeyPath: join(directory, 'key'),
      issuer: 'scanner',
      imageDigest: blob,
      manifestDigest: blob,
    },
    tools: {
      cosign: 'cosign', syft: 'syft', osiPath: 'osi', reviewPath: 'review', binaryPath: 'grype',
      databasePath: 'db', databaseDigest: digest,
    },
  };
}

async function boundedReads()
{
  const directory = await localBundle();
  try
  {
    const file = join(directory, 'bytes');
    const body = Buffer.from([0, 1, 2]);
    await writeFile(file, body);
    const accepted = await boundedFile(file, 3);
    deepStrictEqual(accepted, body);
    await rejects(boundedFile(file, 2), refusal);
    await rejects(boundedFile(directory, Number.MAX_SAFE_INTEGER), refusal);
  }
  finally
  {
    await rm(directory, cleanup);
  }
}
it('accepts the byte limit and refuses larger files and directories', boundedReads);

async function operatorSettings()
{
  const directory = await localBundle();
  try
  {
    const file = join(directory, 'private');
    const config = settings(directory);
    const text = JSON.stringify(config);
    await writeFile(file, text);
    const first = await configuration(file, attempt.silo);
    deepStrictEqual(first.parsed, config);
    await rejects(configuration(file, 'south'), refusal);
    await writeFile(file, text + '\n');
    const second = await configuration(file, attempt.silo);
    notStrictEqual(first.digest, second.digest);
    for (const invalid of ['{', '{}'])
    {
      await writeFile(file, invalid);
      await rejects(configuration(file, attempt.silo), refusal);
    }
  }
  finally
  {
    await rm(directory, cleanup);
  }
}
it('binds the silo to the original bytes and hides private parser errors', operatorSettings);

async function scannerAddress()
{
  const directory = await localBundle();
  try
  {
    const config = settings(directory);
    await writeFile(config.scanner.caFile, '');
    await writeFile(config.scanner.privateKeyPath, '');
    await scannerReady(config);
    const refused = [
      'http://scanner/scan/image-part',
      'https://user@scanner/scan/image-part',
      'https://scanner/scan/image-part?part=1',
      'https://scanner/scan/image-part#first',
      'https://scanner/scan/image',
    ];
    for (const url of refused)
    {
      const scanner = { ...config.scanner, url };
      const changed = { ...config, scanner };
      await rejects(scannerReady(changed), refusal);
    }
    config.scanner.caFile = directory;
    await rejects(scannerReady(config), refusal);
  }
  finally
  {
    await rm(directory, cleanup);
  }
}
it('requires the private HTTPS route and regular credential files', scannerAddress);

async function layerOrder()
{
  const directory = await localBundle();
  try
  {
    const config = settings(directory);
    const folder = join(directory, attempt.silo, attempt.imageDigest);
    const blobs = join(folder, 'blobs');
    const create = { recursive: true };
    await mkdir(blobs, create);
    const imageConfig = join(folder, 'config.json');
    const layerFormat = 'application/octet-stream';
    const layer = { digest: blob, mediaType: layerFormat, size: 2 };
    const descriptor = { layers: [layer] };
    const manifest = join(folder, 'manifest.json');
    await writeFile(manifest, JSON.stringify(descriptor));
    await writeFile(imageConfig, '{"rootfs":{"diff_ids":[]}}');
    await rejects(prepareImage(config, attempt), refusal);
    await writeFile(imageConfig, '{"rootfs":{"diff_ids":["first"]}}');
    const bytes = Buffer.from('ab');
    await writeFile(join(blobs, digest), bytes);
    const image = await prepareImage(config, attempt);
    const expected = { bytes, digest: blob, mediaType: layerFormat, diffId: 'first' };
    deepStrictEqual(image.layers, [expected]);
    const other = { ...attempt, silo: 'south' };
    await rejects(prepareImage(config, other), refusal);
    layer.size = 32 * 1024 * 1024 + 1;
    await writeFile(manifest, JSON.stringify(descriptor));
    await rejects(prepareImage(config, attempt), refusal);
  }
  finally
  {
    await rm(directory, cleanup);
  }
}
it('pairs a layer with its uncompressed digest and checks the saved size and silo', layerOrder);
