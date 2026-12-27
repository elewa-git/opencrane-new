/** @file Send only saved nightly references to Agent Gateway, never fact text or budget details. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  MaintenanceEventType,
  memoryMaintenanceRecordedDataSchema,
  needsNightlyPreparation,
  nightlySource,
} from '@opencrane/events-memory-records';
import { registerHandler } from '@opencrane/handlers/registration';

import { preparationPath } from './request.ts';

const preparationTimeoutMs = 10_000;

/** Register the reaction for a saved night, preserving retries when its result is uncertain. */
export function memoryPrepareHandler(maintenanceUrl: string)
{
  /** Ignore completed work and events from other sources. */
  async function prepare(event: EventEnvelope): Promise<void>
  {
    if (event.type !== MaintenanceEventType.Recorded || event.source !== nightlySource)
      return;
    const run = memoryMaintenanceRecordedDataSchema.parse(event.data);
    if (!needsNightlyPreparation(run))
      return;
    const request = { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scopeId: run.scopeId, nightId: run.nightId }),
      signal: AbortSignal.timeout(preparationTimeoutMs) };
    const response = await fetch(`${maintenanceUrl}${preparationPath}`, request);
    if (!response.ok)
      throw new Error('Nightly memory preparation unavailable');
  }
  return registerHandler('dream-memory', prepare);
}
