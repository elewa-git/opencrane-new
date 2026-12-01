import { Client } from 'pg';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { connectNats } from '@opencrane/event-store';
import { memoryProjectionSchema } from '@opencrane/projections';
import { createLogger } from '@opencrane/observability';
import { infoSchema } from './event-backup.ts';
import { pilotProjectionNames } from './pilot-projections.ts';

export function packageDatabaseConnection(variable: string) {
  return { connectionString: process.env[variable],
    connectionTimeoutMillis: 2000, query_timeout: 5000 };
}

export async function readPackageCheckpoints() {
  const projectionOptions = packageDatabaseConnection('PROJECTION_DATABASE_URL');
  const projection = new Client(projectionOptions);
  const handlerOptions = packageDatabaseConnection('HANDLER_DATABASE_URL');
  const handler = new Client(handlerOptions);
  try {
    await projection.connect();
    const rows = await projection.query<{ name: string; sequence: string }>(
      'SELECT name, sequence::text FROM public.projection_checkpoints UNION ALL ' +
      `SELECT name, sequence::text FROM ${memoryProjectionSchema}.projection_checkpoints`);
    const result: Record<string, number> = {};
    for (const row of rows.rows) {
      result[row.name] = Number(row.sequence);
    }
    await handler.connect();
    const dispatch = await handler.query<{ sequence: string }>(
      'SELECT sequence::text FROM handler_dispatcher WHERE id=1');
    result['dispatcher'] = Number(dispatch.rows[0]?.sequence);
    return result;
  } finally {
    // Wait for both clients to disconnect before verification counts other connections.
    await Promise.all([projection.end(), handler.end()]);
  }
}

export async function waitForPackageCatchUp(providerMode: boolean) {
  const connection = await connectNats();
  try {
    const requestOptions = { timeout: 2000 };
    const reply = await connection.request('$JS.API.STREAM.INFO.EVENTS', '{}', requestOptions);
    const payload = reply.json();
    const info = infoSchema.parse(payload);
    const sequence = info.state.last_seq;
    const names = [...pilotProjectionNames(providerMode), 'memory', 'dispatcher'];
    const deadline = Date.now() + 120_000;
    while (true) {
      const positions = await readPackageCheckpoints();
      function behind(name: string) {
        const position = positions[name];
        return position === undefined || !Number.isSafeInteger(position) || position < sequence;
      }
      const pending = names.filter(behind);
      if (pending.length === 0) return;
      if (Date.now() >= deadline) {
        throw new Error(`Readers did not catch up: ${pending.join(', ')}`);
      }
      await delay(500);
    }
  } finally {
    await connection.close();
  }
}

async function run() {
  const providerMode = process.argv[2] === 'provider';
  await waitForPackageCatchUp(providerMode);
}

function failed(cause: unknown) {
  const logger = createLogger('package-catch-up');
  const errorOptions = { cause };
  const error = new Error('Package readers did not catch up', errorOptions);
  const failure = { err: error };
  logger.error(failure, 'Package readers did not catch up');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run().catch(failed);
}
