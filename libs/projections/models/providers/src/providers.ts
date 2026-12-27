/**
 * @file Save each provider's current facts and model choices in tables that can be read quickly.
 *
 * The event log remains the record. These tables can be dropped and rebuilt from it.
 */
import { z } from 'zod';

import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { providerBindingSchema, providerRetiredSchema } from '@opencrane/events-models-providers';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';

import { applyProvider, retirementBinding } from './provider-state.logic.ts';
import type { ProviderState } from './models/provider-state.model.ts';

/** Use the same rules for the live tables and the temporary ones filled during a rebuild. */
function providerProjection(name: string): Projection {
  const bindings = name === 'providers' ? 'model_bindings' : 'model_bindings_replay';
  return { name, create, drop, apply };
  /** Create the provider and model choice tables when they are missing. */
  async function create(db: Query) {
    await db.query(`CREATE TABLE IF NOT EXISTS ${bindings}
      (silo TEXT NOT NULL, kind TEXT NOT NULL, dependant_id TEXT NOT NULL,
      task TEXT NOT NULL, state JSONB NOT NULL, PRIMARY KEY (silo, kind, dependant_id, task))`);
    await db.query(`CREATE TABLE IF NOT EXISTS ${name}
      (silo TEXT NOT NULL, provider_id TEXT NOT NULL, state JSONB NOT NULL,
      PRIMARY KEY (silo, provider_id))`);
  }
  /** Remove both tables together. */
  async function drop(db: Query) {
    await db.query(`DROP TABLE IF EXISTS ${bindings}`);
    await db.query(`DROP TABLE IF EXISTS ${name}`);
  }
  /** Save one provider event and any model choice it changes. */
  async function apply(db: Query, event: EventEnvelope, position: number) {
    if (!event.type.startsWith('provider.')) {
      return;
    }
    const data = z.object({ providerId: z.string() }).parse(event.data);
    const values = [event.silo, data.providerId];
    const existing = await db.query<{ state: ProviderState }>(
      `SELECT state FROM ${name} WHERE silo = $1 AND provider_id = $2`, values);
    const state = applyProvider(existing.rows[0]?.state, event, position);
    if (event.type === 'provider.model_binding_set') {
      const choice = providerBindingSchema.parse(event.data);
      const saved = { ...choice, position };
      await db.query(`INSERT INTO ${bindings} VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (silo, kind, dependant_id, task) DO UPDATE SET state = EXCLUDED.state`,
      [event.silo, choice.kind, choice.dependantId, choice.task, JSON.stringify(saved)]);
    }
    if (event.type === 'provider.retired') {
      const retirement = providerRetiredSchema.parse(event.data);
      for (const choice of retirement.choices) {
        const key = [event.silo, choice.kind, choice.dependantId, choice.task];
        const previous = await db.query<{ state: { providerId: string; model: string;
          state: string; position: number } }>(`SELECT state FROM ${bindings} WHERE silo = $1 AND kind = $2
          AND dependant_id = $3 AND task = $4`, key);
        const binding = previous.rows[0]?.state;
        if (!binding || binding.providerId !== choice.old.providerId ||
          binding.model !== choice.old.model || binding.state !== choice.old.state ||
          binding.position !== choice.old.bindingSequence) {
          throw new Error('Retirement binding changed');
        }
        const saved = retirementBinding(retirement, choice, position);
        await db.query(`UPDATE ${bindings} SET state = $5 WHERE silo = $1 AND kind = $2
          AND dependant_id = $3 AND task = $4`, [...key, JSON.stringify(saved)]);
      }
    }
    await db.query(`INSERT INTO ${name} VALUES ($1, $2, $3)
      ON CONFLICT (silo, provider_id) DO UPDATE SET state = EXCLUDED.state`,
    [...values, JSON.stringify(state)]);
  }
}
/** Keep the tables that administrators and Models read. */
export const providers = providerProjection('providers');
/** Fill temporary tables during a rebuild, leaving the live ones in use. */
export const replayProviders = providerProjection('providers_replay');
/** List the providers of one installation without their secret references. */
export async function readProviders(db: Query, silo: string, providerId?: string) {
  let sql = 'SELECT state FROM providers WHERE silo = $1';
  const parameters = [silo];
  if (providerId) {
    sql += ' AND provider_id = $2';
    parameters.push(providerId);
  }
  sql += ' ORDER BY provider_id';
  const result = await db.query<{ state: ProviderState }>(sql, parameters);
  /** Leave out the location of the saved key. */
  function publicState(row: { state: ProviderState }) {
    const { secretRef: _secretRef, ...state } = row.state;
    return state;
  }
  return result.rows.map(publicState);
}
