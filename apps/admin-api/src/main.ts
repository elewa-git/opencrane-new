/** @file Run the permission setter as a process with its own connections and shutdown signals. */
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { createLogger } from '@opencrane/observability';
import { serviceLogCause } from '@opencrane/observability-sanitisation';
import { connectMemberFeed, connectProjectionDb } from '@opencrane/projections-database/postgres';

import { startAdminApi } from './permission-setter/listener.ts';
import type { AdminListener } from './permission-setter/listener.types.ts';
import { adminSettings } from './settings.ts';

const logger = createLogger('admin-api');
const terminate = 'SIGTERM';
const interrupt = 'SIGINT';

/** Preserve the cause of a failed database connection without logging browser requests. */
function projectionFailed(err: Error): void
{
  logger.error({ err }, 'Admin projection connection failed');
}

/** Announce readiness only after the process can drain requests on termination. */
async function serve(listener: AdminListener): Promise<void>
{
  const requested = Promise.withResolvers<void>();

  /** Let the first stop request start a single shutdown. */
  function stop(): void
  {
    requested.resolve();
  }

  process.on(terminate, stop);
  process.on(interrupt, stop);
  try
  {
    const address = new URL(listener.url);
    const ready = { adminPort: Number(address.port) };
    logger.info(ready, 'Admin API listening');
    await requested.promise;
    await listener.close();
  }
  finally
  {
    process.off(terminate, stop);
    process.off(interrupt, stop);
  }
}

/** Keep the event log available through the last write and release it even if startup fails. */
async function run(): Promise<void>
{
  const { auth, binding, database, address, port, readOnly } = adminSettings(process.env);
  const events = await connectEventStore();
  try
  {
    const feed = await connectMemberFeed(database);
    const projection = connectProjectionDb(database, projectionFailed);
    try
    {
      const permissions = {
        silo: binding.silo, binding, store: events.store, db: projection.db, feed,
      };
      const settings = { auth, permissions, address, port, readOnly };
      const listener = await startAdminApi(settings);
      await serve(listener);
    }
    finally
    {
      await Promise.all([feed.close(), projection.close()]);
    }
  }
  finally
  {
    await events.close();
  }
}

try
{
  await run();
}
catch (cause)
{
  const err = serviceLogCause.parse(cause);
  logger.error({ err }, 'Admin API stopped after a failure');
  process.exitCode = 1;
}
