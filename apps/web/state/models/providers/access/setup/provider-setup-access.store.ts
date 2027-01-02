/** @file Track unfinished grant changes while the admin moves between provider setup steps. */

import { signal } from '@angular/core';
import { AccessPhase, type AccessOutcome } from '../model-access.types';

/** Keep decisions from all inline editors together during one provider setup. */
export class ProviderSetupAccessStore
{
  private readonly startedValue = signal(false);
  private readonly outcomesValue = signal<AccessOutcome[]>([]);

  /** Keep the editors mounted when the admin returns to a previous step. */
  readonly started = this.startedValue.asReadonly();
  /** Show each recipient’s latest decision on the final summary. */
  readonly outcomes = this.outcomesValue.asReadonly();

  /** Open an editor only after the admin first visits the access step. */
  start(): void
  {
    this.startedValue.set(true);
  }

  /** Keep the latest result per model and recipient without losing other decisions. */
  record(outcome: AccessOutcome): string[]
  {
    const rows: AccessOutcome[] = [];
    for (const row of this.outcomes())
    {
      if (row.modelId === outcome.modelId && row.grantee.granteeId === outcome.grantee.granteeId
        && row.grantee.granteeKind === outcome.grantee.granteeKind)
        continue;
      rows.push(row);
    }
    rows.push(outcome);
    this.outcomesValue.set(rows);
    const pending: string[] = [];
    for (const row of rows)
    {
      if (row.phase === AccessPhase.Applying || row.phase === AccessPhase.Uncertain)
      {
        pending.push(row.modelId);
      }
    }
    return pending;
  }
}
