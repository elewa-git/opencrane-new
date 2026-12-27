/** @file Replace the installed application images while the services that write events are stopped. */
import type { KeyCheckRelease } from '../package/key-check-secrets.types.ts';
import { ComputerImagePullRefused } from './package-error.ts';
import { warmUpPackage } from './package-warm-up.ts';
import { computerPullArguments, computerPullNodes, computerPullProcessTimeout, type NodeIdentity }
  from './computer-image-pull.ts';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createLogger } from '@opencrane/observability';
import { eventWriters } from '../package/pilot-writers.ts';
import { publishComputerImage } from '../package/publish-approved-images.mjs';
import { directory, root } from './config.ts';
import { readBoundedJson, readBoundedText } from './bounded-input.ts';
import { backupBeforeUpdate, requireIdleBackup, updateBackupLock } from './pilot-update-backup.ts';
import { checkScanner, checkUpdateScanners } from './pilot-update-scanner.ts';
import { modelRuntimeSettings } from '../package/model-settings.ts';
import { checkComputerImages, recordComputers, refreshComputers, replaceComputerTemplates,
  type SavedComputer } from './pilot-computers.ts';
import { checkInheritedKeySettings, command, configureComputerGateway, installedValues, ownedKubectl,
  releaseCommand, verifyReleaseKeys, waitForPilot } from './packaged.ts';
import type { PackageOwner } from './packaged.types.ts';

type UpdateRecord = {
  id: string;
  namespaceUid: string;
  releaseSecretUid: string;
  context: string;
  namespace: string;
  revision: string;
  sourceRevision: string;
  images: Record<string, string>;
  volumes: Record<string, string>;
  computers: SavedComputer[];
  backupId?: string;
};
const logger = createLogger('pilot-update');

async function volumeIds(owner: PackageOwner) {
  const output = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'pvc', '-o', 'json']);
  const list = JSON.parse(output) as { items: Array<{ metadata: { name: string; uid: string } }> };
  const result: Record<string, string> = {};
  for (const item of list.items) {
    result[item.metadata.name] = item.metadata.uid;
  }
  return result;
}

async function recordUpdate(owner: PackageOwner, revision: string,
  sourceRevision: string): Promise<UpdateRecord> {
  const values = await installedValues(owner);
  if (!values.exposure?.public?.enabled || values.pilotRestore?.enabled ||
      !owner.releaseSecretUid || !values.images) {
    throw new Error('The update needs the recorded live pilot, not a recovery installation');
  }
  return { id: randomUUID(), namespaceUid: owner.namespaceUid,
    releaseSecretUid: owner.releaseSecretUid, context: owner.context, namespace: owner.namespace,
    revision, sourceRevision, images: values.images, volumes: await volumeIds(owner),
    computers: await recordComputers(owner) };
}

function recordDirectory(record: UpdateRecord) {
  if (!/^[a-f0-9-]{36}$/u.test(record.id)) {
    throw new Error('The update record ID is invalid');
  }
  return join(directory, `pilot-update-${record.id}`);
}

async function saveUpdateRecord(record: UpdateRecord) {
  const contents = JSON.stringify(record);
  const paths = [join(recordDirectory(record), 'state.json'), join(directory, 'pilot-update.json')];
  for (const path of paths) {
    await writeFile(path, contents, { mode: 0o600 });
  }
}

async function checkRecordedTarget(owner: PackageOwner, record: UpdateRecord) {
  if (record.context !== owner.context || record.namespace !== owner.namespace ||
      record.namespaceUid !== owner.namespaceUid || record.releaseSecretUid !== owner.releaseSecretUid) {
    throw new Error('The update record belongs to another installation');
  }
  const currentVolumes = await volumeIds(owner);
  // Protect the recorded claims while keeping homes created after services restart.
  for (const [name, uid] of Object.entries(record.volumes)) {
    if (currentVolumes[name] !== uid) {
      throw new Error('The pilot volumes differ from the recorded update');
    }
  }
}

async function buildComputer(record: UpdateRecord) {
  const revision = record.sourceRevision;
  const logFile = join(recordDirectory(record), 'computer-build.log');
  const script = 'exec nice -n 10 node "$1" --id "$2" --revision "$3" ' +
    '--computer-only > "$4" 2>&1';
  const args = ['-c', script, 'pilot-computer',
    'scripts/private-memory-qualification/build-images.mjs', process.env['DEV_STACK_ID']!,
    revision, logFile];
  await command('bash', args, 1_800_000);
  const output = await readBoundedText(logFile);
  const trimmed = output.trim();
  const lines = trimmed.split('\n');
  const filename = lines.at(-1);
  if (!filename) {
    throw new Error('The computer build did not return its checked record');
  }
  const result = await readBoundedJson(filename) as {
    sourceRevision: string; computer: { archive: string; manifestDigest: string };
  };
  if (result.sourceRevision !== revision) {
    throw new Error('The computer source revision differs');
  }
  const image = await publishComputerImage(result.computer);
  await writeFile(join(recordDirectory(record), 'computer-image'), `${image}\n`, { mode: 0o600 });
  return image;
}

async function checkPilotHealth(owner: PackageOwner) {
  await waitForPilot(owner);
  const script = `for (const url of ['http://127.0.0.1:8080/healthz',
    'http://127.0.0.1:43002/healthz/ready']) {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) {
        throw new Error('Pilot health failed');
      }
    }`;
  await ownedKubectl(owner, ['-n', owner.namespace, 'exec', 'deployment/server', '-c', 'server',
    '--', 'node', '--input-type=module', '-e', script]);
}

/** Verify the target, scanner and key identities before restoring the recorded release. */
async function restoreRelease(owner: PackageOwner, record: UpdateRecord) {
  await checkRecordedTarget(owner, record);
  await requireIdleBackup(owner, record.id);
  await checkScanner(owner, record.revision);
  const rollback = await installedValues(owner, record.revision);
  await checkInheritedKeySettings(owner, rollback);
  await verifyReleaseKeys(owner, rollback, false);
  await releaseCommand(owner, ['rollback', owner.release, record.revision, '--history-max', '0',
    '--wait=false'], 180_000);
  await configureComputerGateway(owner);
  await replaceComputerTemplates(owner, record.computers);
  await ownedKubectl(owner, ['-n', owner.namespace, 'scale', 'deployment/worker-computers',
    '--replicas=1']);
  await checkPilotHealth(owner);
  await checkComputerImages(owner, record.computers);
  const values = await installedValues(owner);
  if (!isDeepStrictEqual(values.images, record.images)) {
    throw new Error('The rolled-back image pins differ from the recorded images');
  }
  await checkRecordedTarget(owner, record);
}

export async function requireUpdateSource(revision: string) {
  const current = await command('git', ['rev-parse', 'HEAD']);
  if (current !== revision) {
    throw new Error('The approved source revision changed');
  }
  await command('git', ['diff', '--quiet', 'HEAD', '--', 'infra/package/chart']);
  const untracked = await command('git', ['ls-files', '--others', '--', 'infra/package/chart']);
  if (untracked) {
    throw new Error('The chart contains untracked files');
  }
}

/** Pause writers and save the old Computer images for rollback before replacing the templates. */
async function applyUpdateImages(owner: PackageOwner, record: UpdateRecord,
  args: string[], image: string) {
  const nodes = await ownedKubectl(owner, ['get', 'nodes', '-o', 'json']);
  const planned = computerPullNodes(nodes);
  const pullArguments = computerPullArguments(planned);
  const timeout = computerPullProcessTimeout(planned);
  const upgradeArguments = [...args, ...pullArguments];
  await releaseCommand(owner, [...upgradeArguments, '--set', 'pilotUpdatePaused=true'], timeout);
  await ownedKubectl(owner, ['-n', owner.namespace, 'wait', '--for=delete', 'pod',
    '-l', `app in (${eventWriters.join(',')},worker-computers)`, '--timeout=60s'], 70_000);
  // Wait until writers have stopped before recording the final computer list.
  // Save their original images before replacing templates so rollback can restore them.
  await refreshComputers(owner, record.computers);
  await saveUpdateRecord(record);
  await configureComputerGateway(owner);
  await replaceComputerTemplates(owner, record.computers, image);
  await releaseCommand(owner, [...upgradeArguments, '--set', 'pilotUpdatePaused=false'], timeout);
  await configureComputerGateway(owner);
  await checkPilotHealth(owner);
  await checkComputerImages(owner, record.computers, image);
  await checkRecordedTarget(owner, record);
  return planned;
}

/** Check the old and new identities again after the build, before pausing any writers. */
export async function updatePilot(owner: PackageOwner, previous: string, settings: string[],
  sourceRevision: string, keys?: KeyCheckRelease)
{
  await requireUpdateSource(sourceRevision);
  await requireIdleBackup(owner);
  const record = await recordUpdate(owner, previous, sourceRevision);
  await checkUpdateScanners(owner, previous, settings);
  const destination = recordDirectory(record);
  const directoryOptions = { mode: 0o700 };
  await mkdir(destination, directoryOptions);
  record.backupId = await backupBeforeUpdate(owner, destination, record.images);
  await saveUpdateRecord(record);
  const image = await buildComputer(record);
  await updateBackupLock(owner, record.id);
  let releaseBackupLock = true;
  let planned: NodeIdentity[];
  try {
    await requireIdleBackup(owner, record.id);
    await checkRecordedTarget(owner, record);
    await checkUpdateScanners(owner, previous, settings);
    await requireUpdateSource(sourceRevision);
    // Override old Secret defaults in every process with the settings from fresh preparation.
    const values = await installedValues(owner);
    await verifyReleaseKeys(owner, values, true);
    if (keys)
      await verifyReleaseKeys(owner, keys, true);
    const runtimeSettings = modelRuntimeSettings(values.models);
    // Keep the original release Secret and the completed bootstrap Job for rollback.
    const chart = resolve(root, 'infra/package/chart');
    const args = ['upgrade', owner.release, chart, '--reuse-values',
      '--history-max', '0', '--wait=false', '--set-string', `images.computer=${image}`,
      '--set-json', `runtimeSettings=${JSON.stringify(runtimeSettings)}`];
    for (const setting of settings) {
      args.push('--set-string', setting);
    }
    try {
      releaseBackupLock = false;
      planned = await applyUpdateImages(owner, record, args, image);
      releaseBackupLock = true;
    } catch (cause) {
      const failure = { err: cause };
      logger.error(failure, 'Pilot update failed; restoring the recorded release');
      try {
        await restoreRelease(owner, record);
        releaseBackupLock = true;
      } catch (rollback) {
        const rollbackFailure = { err: rollback };
        logger.error(rollbackFailure, 'Pilot rollback failed');
        const errors = [cause, rollback];
        const errorOptions = { cause: rollback };
        throw new AggregateError(errors, 'Pilot update and rollback could not be confirmed',
          errorOptions);
      }
      if (cause instanceof ComputerImagePullRefused) {
        throw cause;
      }
      const errorOptions = { cause };
      throw new Error(`Pilot update failed. Helm revision ${previous} was restored`, errorOptions);
    }
  } finally {
    // Retain the backup lock if neither the update nor rollback could restore service.
    if (releaseBackupLock) {
      await updateBackupLock(owner, record.id, true);
    }
  }
  await warmUpPackage(owner, planned);
}

async function readUpdateRecord() {
  try {
    return await readBoundedJson(join(directory, 'pilot-update.json')) as UpdateRecord;
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      logger.error({ err: cause }, 'The rollback record is missing');
      throw new Error('Rollback needs the update record from this installation', { cause });
    }
    throw cause;
  }
}

export async function rollbackPilot(owner: PackageOwner, revision: string) {
  const record = await readUpdateRecord();
  if (record.revision !== revision) {
    throw new Error('Select the revision saved by this update');
  }
  const values = await installedValues(owner);
  if (values.pilotRestore?.enabled) {
    throw new Error('Rollback refuses a recovery installation');
  }
  await checkRecordedTarget(owner, record);
  await requireIdleBackup(owner, record.id);
  await updateBackupLock(owner, record.id);
  await restoreRelease(owner, record);
  await updateBackupLock(owner, record.id, true);
}
