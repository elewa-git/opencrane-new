/** @file Find eligible groups and assistants and look up their saved spending limits. */

import type { z } from 'zod';

import { BudgetScope } from '@opencrane/events-fields/budget';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { readModelAccessCandidates } from '@opencrane/projections';
import { QueryDeadlineExceeded, type Query } from '@opencrane/projections/db';
import type {
  budgetChoicesQuerySchema, budgetChoicesResponseSchema,
} from '@opencrane/protocol-models-budgets';
import {
  BudgetCapStatus, BudgetChoicesStatus,
} from '@opencrane/protocol-models-budgets/choices';

import type { BudgetPageOptions as ReadOptions } from './budget-page.types.ts';
import { readBudget } from './budget-read.ts';
import { readBudgetResource } from './budget-resource.ts';

type ChoiceQuery = z.infer<typeof budgetChoicesQuerySchema>;
type Page = z.infer<typeof budgetChoicesResponseSchema>;

/** Load one page of spending choices under the same deadline as the cap checks. */
async function loadPage(options: ReadOptions, query: ChoiceQuery): Promise<Page> {
  const deadline = performance.now() + 10_000;
  const bounded = { ...options, modelDb: queryBeforeDeadline(options.modelDb, deadline) };
  const position = await options.store.head(undefined, deadline);
  const status = await loadStatus(bounded.modelDb, query.kind, position);
  const candidates = await selectCandidates(bounded, query);
  const caps = await loadCaps(bounded, deadline);
  const rows = await buildRows(bounded, query.kind, candidates.selected, caps, deadline);
  if (performance.now() >= deadline) throw new Error('Choices read expired');
  return { status, rows, next: candidates.next };
}

/** Give each database query only the time left for this page. */
function queryBeforeDeadline(database: Query, deadline: number): Query {
  const readOptions = { deadline };
  /** Refuse to start another read once the page deadline has passed. */
  async function query<Row extends Record<string, unknown>>(sql: string, parameters?: unknown[]) {
    if (performance.now() >= deadline) throw new Error('Choices read expired');
    return database.query<Row>(sql, parameters, readOptions);
  }
  return { query };
}

/** Report a complete page only when all the required tables have caught up. */
async function loadStatus(database: Query, kind: ChoiceQuery['kind'], position: number) {
  const required = kind === BudgetScope.PayingGroup
    ? ['groups']
    : ['groups', 'model-access'];
  const checkpoints = await database.query<{ name: string; sequence: string }>(
    'SELECT name, sequence FROM projection_checkpoints WHERE name = ANY($1::text[])',
    [required]);
  /** Look for evidence that this table includes the requested event position. */
  function caughtUp(name: string) {
    /** Match the table by name and allow a later position. */
    function matches(row: { name: string; sequence: string }) {
      return row.name === name && Number(row.sequence) >= position;
    }
    return checkpoints.rows.some(matches);
  }
  if (required.every(caughtUp))
    return BudgetChoicesStatus.Current;
  return BudgetChoicesStatus.Applying;
}

/** Continue from the last candidate examined, even if some choices are later excluded. */
async function selectCandidates(options: ReadOptions, query: ChoiceQuery) {
  const kind = query.kind === BudgetScope.PayingGroup
    ? GranteeKind.Team
    : GranteeKind.Assistant;
  const candidates = await readModelAccessCandidates(options.modelDb, options.silo,
    kind, query.after, query.limit);
  const selected = candidates.slice(0, query.limit);
  let next: string | null = null;
  if (candidates.length > query.limit) next = selected.at(-1)?.id ?? null;
  return { selected, next };
}

type Caps = Awaited<ReturnType<typeof loadCaps>>;
/** Keep an unavailable limit distinct from an absent limit or a limit of zero. */
function capFor(caps: Caps, kind: ChoiceQuery['kind'], id: string): Page['rows'][number]['cap'] {
  if (!caps)
    return { status: BudgetCapStatus.Unavailable };
  /** Match a limit by both the kind of resource and its id. */
  function matches(cap: NonNullable<Caps>[number]) {
    return cap.scope === kind && cap.scopeId === id;
  }
  const saved = caps.find(matches);
  if (!saved)
    return { status: BudgetCapStatus.NotConfigured };
  return { status: BudgetCapStatus.Set, ceilingCents: saved.ceilingCents };
}

/** Check each resource against its saved history before including it on the page. */
async function buildRows(options: ReadOptions, kind: ChoiceQuery['kind'],
  candidates: { id: string }[], caps: Caps, deadline: number) {
  const rows: Page['rows'] = [];
  try {
    for (const candidate of candidates) {
      const resource = await readBudgetResource(options.store, options.silo,
        kind, candidate.id, deadline);
      if (!resource) continue;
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
async function loadCaps(options: ReadOptions, deadline: number) {
  try {
    const position = await options.store.head(`budget-${options.silo}`, deadline);
    const budget = await readBudget(options.modelDb, options.silo);
    if (budget.sequence >= position) return budget.ceilings;
  } catch (error) {
    if (error instanceof QueryDeadlineExceeded) throw error;
    // Keep a failed or incomplete cap read distinct from a confirmed absence.
  }
  return undefined;
}

export { loadPage };
