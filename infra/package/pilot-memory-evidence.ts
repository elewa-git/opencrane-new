import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { connectNats, createEventStore } from '@opencrane/event-store';
import { captureMemberKeys, currentMemoryArchiveId, pilotBackupKeyFile, pilotKeyDirectories } from './pilot-member-keys.ts';
import { captureMemoryHistory, checkCurrentMemoryHistory } from './pilot-memory-history.ts';
import { restoreKube } from './pilot-restore-kube.ts';

const deployments = z.object({ items: z.array(z.object({
  spec: z.object({ replicas: z.literal(0) }),
})).length(2) });
const stoppedPods = z.object({ items: z.array(z.unknown()).length(0) });

async function requireStoppedSource(deadline: number) {
  const stopped = await restoreKube(['get', 'deployments', 'server', 'worker-dispatcher',
    '-o', 'json'], deadline);
  deployments.parse(JSON.parse(stopped));
  const pods = await restoreKube(['get', 'pods', '-l',
    'app in (server,worker-dispatcher)', '-o', 'json'], deadline);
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
    const identity = { id: currentMemoryArchiveId, silo, sequence: history.sequence };
    await captureMemberKeys(target, identity, backupKeyFile, pilotKeyDirectories);
    const historyFile = join(directory, 'current-memory-events.json');
    await writeFile(historyFile, bytes,
      { mode: 0o600, flag: 'wx', flush: true });
    await checkCurrentMemoryHistory(pilotKeyDirectories.memory, history, historyFile);
    await requireStoppedSource(deadline);
    if (await store.head(undefined, store.clock.now() + 2000) !== history.sequence) {
      throw new Error('Source history changed during the export');
    }
    process.stdout.write('PASS current Memory deletion evidence exported; keep the source stopped\n');
  } finally {
    await connection.close();
  }
}
