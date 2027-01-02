/** @file Find eligible groups and assistants and look up their saved spending limits. */

import type { z } from 'zod';

import { BudgetScope } from '@opencrane/events-fields/budget';
import { QueryDeadlineExceeded, type Query } from '@opencrane/projections/db';
import { assistantCandidates, teamCandidates } from '@opencrane/projections-models-access';
import type {
  budgetChoicesQuerySchema, budgetChoicesResponseSchema,
} from '@opencrane/protocol-models-budgets';
import {
  BudgetCapStatus, BudgetChoicesStatus,
} from '@opencrane/protocol-models-budgets/choices';

import type { BudgetPageOptions as ReadOptions } from '@opencrane/budgets-pages/types';
import { readBudget } from '@opencrane/budgets-pages';
import { readBudgetResource } from './budget-resource.ts';

type ChoiceQuery = z.infer<typeof budgetChoicesQuerySchema>;
type Page = z.infer<typeof budgetChoicesResponseSchema>;

type Checkpoint = { name: string; sequence: string };
type DatabaseRead = NonNullable<Parameters<Query['query']>[2]>;

const pageTimeoutMs = 10_000;
const groupCheckpoint = 'groups';
const assistantCheckpoint = 'model-access';

/** Load one page of spending choices under the same deadline as the cap checks. */
export async function loadPage(options: ReadOptions, query: ChoiceQuery): Promise<Page>
{
  const deadline = performance.now() + pageTimeoutMs;
  const read = { deadline };
  const source = { ...options };
  const position = await options.store.head(undefined, deadline);
  const status = await loadStatus(source.modelDb, query.kind, position, read);
  const candidates = await selectCandidates(source, query, read);
  const caps = await loadCaps(source, read);
  const rows = await buildRows(source, query.kind, candidates.selected, caps, deadline);
  requireTimeLeft(deadline);
  return { status, rows, next: candidates.next };
}

/** Refuse to start another read or serve the final page once its deadline has passed. */
function requireTimeLeft(deadline: number)
{
  if (performance.now() >= deadline)
    throw new Error('Choices read expired');
}

/** Report a complete page only when all the required tables have caught up. */
async function loadStatus(
  database: Query, kind: ChoiceQuery['kind'], position: number, read: DatabaseRead,
)
{
  const required = kind === BudgetScope.PayingGroup
    ? [groupCheckpoint]
    : [groupCheckpoint, assistantCheckpoint];
  const sql = 'SELECT name, sequence FROM projection_checkpoints WHERE name = ANY($1::text[])';
  requireTimeLeft(read.deadline);
  const checkpoints = await database.query<Checkpoint>(sql, [required], read);

  /** Look for evidence that this table includes the requested event position. */
  function caughtUp(name: string)
  {
    /** Match the table by name and allow a later position. */
    function matches(row: Checkpoint)
    {
      return row.name === name && Number(row.sequence) >= position;
    }
    return checkpoints.rows.some(matches);
  }
  if (required.every(caughtUp))
    return BudgetChoicesStatus.Current;
  return BudgetChoicesStatus.Applying;
}

/** Continue from the last candidate examined, even if some choices are later excluded. */
async function selectCandidates(options: ReadOptions, query: ChoiceQuery, read: DatabaseRead)
{
  const list = query.kind === BudgetScope.PayingGroup ? teamCandidates : assistantCandidates;
  requireTimeLeft(read.deadline);
  const candidates = await list(options.modelDb, options.silo, query.after, query.limit, read);
  const selected = candidates.slice(0, query.limit);
  let next: string | null = null;
  if (candidates.length > query.limit)
    next = selected.at(-1)?.id ?? null;
  return { selected, next };
}

type Caps = Awaited<ReturnType<typeof loadCaps>>;
/** Keep an unavailable limit distinct from an absent limit or a limit of zero. */
function capFor(caps: Caps, kind: ChoiceQuery['kind'], id: string): Page['rows'][number]['cap']
{
  if (!caps)
    return { status: BudgetCapStatus.Unavailable };
  /** Match a limit by both the kind of resource and its id. */
  function matches(cap: NonNullable<Caps>[number])
  {
    return cap.scope === kind && cap.scopeId === id;
  }
  const saved = caps.find(matches);
  if (!saved)
    return { status: BudgetCapStatus.NotConfigured };
  return { status: BudgetCapStatus.Set, ceilingCents: saved.ceilingCents };
}

/** Check each resource against its saved history before including it on the page. */
async function buildRows(
  options: ReadOptions, kind: ChoiceQuery['kind'], candidates: { id: string }[],
  caps: Caps, deadline: number,
)
{
  const rows: Page['rows'] = [];
  try {
    for (const candidate of candidates) {
      const positions = new Map<string, number>();
      const lookup = { store: options.store, silo: options.silo, deadline, positions };
      const resource = await readBudgetResource(lookup, kind, candidate.id);
      if (!resource)
        continue;
      const cap = capFor(caps, kind, candidate.id);
      const row = { ...resource, cap };
      rows.push(row);
    }
  } catch (cause) {
    // Treat corrupt resource history as unavailable, separately from caller access.
    throw new Error('Choices unavailable', { cause });
  }
  return rows;
}

/** Show spending limits only when the budget table includes the latest saved change. */
async function loadCaps(options: ReadOptions, read: DatabaseRead)
{
  try {
    const position = await options.store.head(`budget-${options.silo}`, read.deadline);
    requireTimeLeft(read.deadline);
    const budget = await readBudget(options.modelDb, options.silo, undefined, read);
    if (budget.sequence >= position)
      return budget.ceilings;
  } catch (error) {
    if (error instanceof QueryDeadlineExceeded)
      throw error;
    // Keep a failed or incomplete cap read distinct from a confirmed absence.
  }
  return undefined;
}
