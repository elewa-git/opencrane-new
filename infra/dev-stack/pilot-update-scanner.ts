import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseAllDocuments } from 'yaml';
import { createLogger } from '@opencrane/observability';
import { readApprovedRelease } from '../clamav/release.mjs';
import { requireScannerRefreshLayout } from '../package/scanner-refresh.mjs';
import { directory, root } from './config.ts';
import { PackageUpdateRefused } from './package-error.ts';
import { command, installedValues, ownedKubectl, releaseCommand } from './packaged.ts';
import type { PackageOwner } from './packaged.types.ts';

const logger = createLogger('pilot-update-scanner');

type ScannerValues = Awaited<ReturnType<typeof installedValues>>;
type RenderedResource = { kind: string; metadata: { name: string } };

async function scannerSettings(owner: PackageOwner, values: ScannerValues, destination: string) {
  const name = values.secrets?.scanner;
  const image = values.images?.['scanner'];
  const approvedSha = values.scanner?.approvedSha;
  if (!name || !image || !approvedSha) {
    throw new Error('The recorded scanner approval is missing');
  }
  const secretText = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'secret', name,
    '-o', 'json']);
  const secret = JSON.parse(secretText) as { data: Record<string, string> };
  const directoryOptions = { recursive: true, mode: 0o700 };
  await mkdir(destination, directoryOptions);
  const fileOptions = { mode: 0o600 };
  for (const file of ['signatures.json', 'release.json']) {
    const encoded = secret.data[file];
    if (!encoded) {
      throw new Error('The recorded scanner files are missing');
    }
    const bytes = Buffer.from(encoded, 'base64');
    await writeFile(join(destination, file), bytes, fileOptions);
  }
  return { image, approvedSha, manifestPath: join(destination, 'signatures.json'),
    releasePath: join(destination, 'release.json') };
}

export async function checkScanner(owner: PackageOwner, revision: string,
  margin = 0) {
  const output = await releaseCommand(owner, ['get', 'values', owner.release, '--revision',
    revision, '-o', 'json']);
  const values = JSON.parse(output) as ScannerValues;
  const settings = await scannerSettings(owner, values, join(directory, 'rollback-scanner'));
  const now = Date.now();
  await readApprovedRelease(settings, now);
  if (margin) {
    // Keep a full maintenance hour when the previous approval is still current.
    await readApprovedRelease(settings, now + margin);
  }
}

function targetScannerValues(values: ScannerValues, settings: string[]): ScannerValues {
  const selected: Record<string, string> = {};
  for (const setting of settings) {
    const separator = setting.indexOf('=');
    selected[setting.slice(0, separator)] = setting.slice(separator + 1);
  }
  const image = selected['images.scanner'];
  const approvedSha = selected['scanner.approvedSha'];
  const scanner = selected['secrets.scanner'];
  if (!image || !approvedSha || !scanner) {
    throw new Error('The update needs a fresh target scanner approval');
  }
  return { ...values, images: { ...values.images, scanner: image },
    scanner: { approvedSha }, secrets: { ...values.secrets, scanner } };
}

async function checkTargetLayout(owner: PackageOwner, values: ScannerValues, settings: string[]) {
  const filename = join(directory, 'update-scanner-values.json');
  const fileOptions = { mode: 0o600 };
  await writeFile(filename, JSON.stringify(values), fileOptions);
  const chart = resolve(root, 'infra/package/chart');
  const args = ['template', owner.release, chart, '--values', filename,
    '--set', 'pilotUpdatePaused=false'];
  for (const setting of settings) {
    args.push('--set-string', setting);
  }
  const output = await command('helm', args);
  const documents = parseAllDocuments(output);
  const resources: RenderedResource[] = [];
  for (const document of documents) {
    resources.push(document.toJS() as RenderedResource);
  }
  function scanner(resource: RenderedResource) {
    return resource.kind === 'Deployment' && resource.metadata.name === 'scanner';
  }
  function server(resource: RenderedResource) {
    return resource.kind === 'Deployment' && resource.metadata.name === 'server';
  }
  requireScannerRefreshLayout(resources.find(scanner), resources.find(server));
}

export async function checkUpdateScanners(owner: PackageOwner, revision: string, settings: string[]) {
  const installed = await installedValues(owner);
  const target = targetScannerValues(installed, settings);
  const targetSettings = await scannerSettings(owner, target, join(directory, 'update-scanner'));
  await readApprovedRelease(targetSettings, Date.now());
  await checkTargetLayout(owner, installed, settings);
  await checkRollbackScanner(owner, revision);
}

export async function checkRollbackScanner(owner: PackageOwner, revision: string) {
  try {
    await checkScanner(owner, revision, 3_600_000);
  } catch (cause) {
    if (cause instanceof Error && cause.cause === 'expired') {
      const failure = { err: cause };
      logger.error(failure, 'The installed scanner approval cannot support rollback');
      throw new PackageUpdateRefused(cause);
    }
    throw cause;
  }
}
