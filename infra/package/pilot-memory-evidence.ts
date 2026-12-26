/** @file Export current Memory deletions only while all services that can write events are stopped. */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { connectNats } from '@opencrane/event-store/nats-connection';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { eventWriters } from './pilot-writers.ts';
import { captureMemberKeys, currentMemoryArchiveIdentity, pilotBackupKeyFile,
  pilotKeyDirectories } from './pilot-member-keys.ts';
import { captureMemoryHistory, checkCurrentMemoryHistory } from './pilot-memory-history.ts';
import { restoreKube } from './pilot-restore-kube.ts';

const zeroReplicas = z.literal(0);
const stoppedSpec = z.object({ replicas: zeroReplicas });
const stoppedDeployment = z.object({ spec: stoppedSpec });
const deploymentList = z.array(stoppedDeployment);
const stoppedWriters = deploymentList.length(eventWriters.length);
const deployments = z.object({ items: stoppedWriters });
const pod = z.unknown();
const podList = z.array(pod);
const noPods = podList.length(0);
const stoppedPods = z.object({ items: noPods });

/** Refuse to export Memory while a writer can still change the source, even during shutdown. */
async function requireStoppedSource(deadline: number) {
  const stopped = await restoreKube(['get', 'deployments', ...eventWriters,
    '-o', 'json'], deadline);
  deployments.parse(JSON.parse(stopped));
  // Refuse any remaining writer Pod: zero replicas can leave a terminating Pod running.
  const pods = await restoreKube(['get', 'pods', '-l',
    `app in (${eventWriters.join(',')})`, '-o', 'json'], deadline);
  stoppedPods.parse(JSON.parse(pods));
}

export async function exportCurrentMemoryEvidence(directory: string,
  backupKeyFile: string = pilotBackupKeyFile) {
  const deadline = Date.now() + 90_000;
  await requireStoppedSource(deadline);
  const connection = await connectNats();
  try {
    const store = await createEventStore(connection);
    const silo = process.env['SILO_ID'];
    if (!silo) {
      throw new Error('Source silo is missing');
    }
    const history = await captureMemoryHistory(store, silo);
    const bytes = Buffer.from(JSON.stringify(history));
    const target = join(directory, 'current-member-keys');
    const identity = currentMemoryArchiveIdentity(history, bytes);
    await captureMemberKeys(target, identity, backupKeyFile, pilotKeyDirectories);
    const historyFile = join(directory, 'current-memory-events.json');
    await writeFile(historyFile, bytes,
      { mode: 0o600, flag: 'wx', flush: true });
    await checkCurrentMemoryHistory(pilotKeyDirectories.memory, history);
    await requireStoppedSource(deadline);
    if (await store.head(undefined, store.clock.now() + 2000) !== history.sequence) {
      throw new Error('Source history changed during the export');
    }
    process.stdout.write('PASS current Memory deletion evidence exported; keep the source stopped\n');
  } finally {
    await connection.close();
  }
}
