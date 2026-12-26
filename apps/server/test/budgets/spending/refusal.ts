/** @file Check that a rejected report contains a public status and no charge details. */

import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import { SpendingExample } from './examples.ts';

const status = z.enum([
  SpendingExample.Refused, SpendingExample.Restart, SpendingExample.Unavailable,
]);
const refusal = z.strictObject({ status });

/** Fail if the report returns a row, a private error or an unexpected status with a refusal. */
export function refusedReport(response: LightMyRequestResponse)
{
  return refusal.parse(response.json());
}
