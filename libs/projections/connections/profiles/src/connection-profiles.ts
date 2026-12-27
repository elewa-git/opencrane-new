/** @file Index personal profile identifiers and the position where each first appeared. */
import { personalConnectionCreation } from '@opencrane/events-connections/accounts';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

import { connectionProfileCheckpoint } from './checkpoint.ts';

/** Prepare the profile index and its member and server lookup before replay. */
async function create(db: Query)
{
  await db.query(`CREATE TABLE IF NOT EXISTS connection_profiles (
    silo TEXT NOT NULL, member_id TEXT NOT NULL, server_id TEXT NOT NULL,
    profile_id TEXT NOT NULL, position BIGINT NOT NULL,
    PRIMARY KEY (silo, member_id, server_id, profile_id))`);
  await db.query(`CREATE INDEX IF NOT EXISTS connection_profiles_page
    ON connection_profiles (silo, member_id, server_id, position)`);
}

/** Clear the index when a rebuild must read the saved events again. */
async function drop(db: Query)
{
  await db.query('DROP TABLE IF EXISTS connection_profiles');
}

/** Add only a personal activation recorded on the matching member's profile stream. */
async function apply(db: Query, event: EventEnvelope, position: number)
{
  const profile = personalConnectionCreation(event);
  if (!profile)
    return;
  // Keep only the first saved creation position. Current state comes from event history.
  await db.query(`INSERT INTO connection_profiles
    (silo, member_id, server_id, profile_id, position) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT DO NOTHING`,
  [event.silo, profile.userId, profile.serverId, profile.profile, position]);
}

/** Run this projection with its own saved position in the tool catalogue worker. */
export const connectionProfiles: Projection = {
  name: connectionProfileCheckpoint,
  create,
  drop,
  apply,
};
