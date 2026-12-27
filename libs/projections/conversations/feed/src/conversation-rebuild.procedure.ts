/**
 * @file Replace the chat tables with rows replayed from the event log.
 *
 * Operators run this when startup says that the tables need rebuilding.
 */
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { EventSource } from '@opencrane/projections/models/event-source';
import type { Projection } from '@opencrane/projections/models/projection';
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Db } from '@opencrane/projections/db';

import { conversations } from './conversation-projection.infra.ts';
import { createConversationTables } from './conversation-tables.infra.ts';

/** Stop readers and workers before replacing the feed and participation tables. */
export async function rebuildConversationsProjection(db: Db, source: EventSource, logger: Logger)
{
  if (!db.lock) {
    throw new Error('Conversations replay requires projection locking');
  }
  // Initialise runner records before rebuilding old tables and creating new indexes.
  /** Skip the checks that would refuse the old tables this rebuild replaces. */
  async function initialiseReplay()
  {
    // Leave old tables intact until rebuild drops them and creates the new shape.
  }
  const initialProjection: Projection = { ...conversations, create: initialiseReplay };
  const replayProjection: Projection = { ...conversations, create: createConversationTables };
  /** Replay the whole log while holding the lock, and return the last position. */
  async function rebuild(locked: Db): Promise<number>
  {
    const runner = new ProjectionRunner(locked, source, logger);
    await runner.initialise(initialProjection);
    await runner.rebuild(replayProjection);
    return runner.checkpoint(replayProjection);
  }
  return db.lock(conversations.name, rebuild);
}
