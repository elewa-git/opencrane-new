/** @file Check whether a spending page still describes the same budget projection. */

import type { Query } from '@opencrane/projections/db';
import { budgets } from '@opencrane/budgets-accounting';

/** Share two seconds across the event position, spending rows and final generation check. */
export const spendingPageTimeoutMs = 2_000;

const unavailable = 'Spending unavailable';

/**
 * Check that the projection covers the position captured before loading this page.
 * Read its generation again so the caller can detect a rebuild during the row query.
 */
export async function spendingGeneration(
  database: Query,
  sequence: number,
  requiredPosition: number,
  deadline: number,
): Promise<number>
{
  if (sequence < requiredPosition)
    throw new Error(unavailable);

  const statement = 'SELECT generation FROM projection_generations WHERE name = $1';
  const parameters = [budgets.name];
  const options = { deadline };
  const result = await database.query<{ generation: string }>(statement, parameters, options);
  const current = result.rows[0];
  if (!current)
    throw new Error(unavailable);

  return Number(current.generation);
}

/** A client must restart if a rebuild replaced the rows or invalidated its saved position. */
export function pageReplaced(
  generation: number,
  savedGeneration: number | undefined,
  currentGeneration = generation,
): boolean
{
  if (currentGeneration !== generation)
    return true;

  return savedGeneration !== undefined && savedGeneration !== generation;
}
