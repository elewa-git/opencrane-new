/** @file Send only saved nightly references to Agent Gateway, never fact text or budget details. */
import { preparationPath } from '@opencrane/memory-preparation/request';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { memoryMaintenanceRecordedDataSchema } from '@opencrane/events/memory';
import { registerHandler } from './registration.ts';

const preparationTimeoutMs = 10_000;

/** Register the reaction for a saved night, preserving retries when its result is uncertain. */
export function memoryPrepareHandler(maintenanceUrl: string)
{
  /** Ignore completed work and events from other sources. */
  async function prepare(event: EventEnvelope): Promise<void>
  {
    if (event.type !== 'memory.maintenance_recorded' ||
        event.source !== 'opencrane-nightly') {
      return;
    }
    const run = memoryMaintenanceRecordedDataSchema.parse(event.data);
    if (run.action !== 'due' && run.reason !== 'qualification_blocked') {
      return;
    }
    const request = { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: run.scopeId, nightId: run.nightId }),
      signal: AbortSignal.timeout(preparationTimeoutMs) };
    const response = await fetch(`${maintenanceUrl}${preparationPath}`, request);
    if (!response.ok)
      throw new Error('Nightly memory preparation unavailable');
  }
  return registerHandler('dream-memory', prepare);
}
