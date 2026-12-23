import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { ModelAccessEditor } from './model-access-editor.component';
import { GranteeKind } from '../../../../../state/models/providers/provider.types';
import {
  AccessPhase, GrantAction, type AccessOutcome,
} from '../../../../../state/models/providers/model-access.types';
import type { ProviderRow } from '../../../../../state/models/providers/provider-api';
import { formatTime, providerFacts } from '../../../../../state/models/providers/provider-display';

@Component({
  selector: 'oc-provider-setup-access',
  imports: [ModelAccessEditor],
  templateUrl: './provider-setup-access.component.html',
  styleUrl: './provider-setup.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProviderSetupAccess
{
  readonly models = input<string[]>([]);
  readonly provider = input<ProviderRow>();
  readonly active = input(false);
  readonly done = input(false);
  protected readonly started = signal(false);
  readonly modelsRevision = input<number>();
  readonly pendingModels = output<string[]>();
  readonly lostAccess = output<void>();
  protected readonly outcomes = signal<AccessOutcome[]>([]);
  protected readonly facts = providerFacts;
  protected readonly time = formatTime;

  /** Watch for the access step to open before starting its editor. */
  constructor()
  {
    effect(this.start.bind(this));
  }
  /** Keep the editor mounted after its first visit so it retains progress. */
  private start(): void
  {
    if (this.active())
      this.started.set(true);
  }
  /** Keep the latest result per model and recipient without losing other decisions. */
  protected record(outcome: AccessOutcome): void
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
    this.outcomes.set(rows);
    const pending: string[] = [];
    for (const row of rows)
    {
      if (row.phase === AccessPhase.Applying || row.phase === AccessPhase.Uncertain)
      {
        pending.push(row.modelId);
      }
    }
    this.pendingModels.emit(pending);
  }
  /** Flag an assistant whose access grant has yet to be confirmed. */
  protected missing(outcome: AccessOutcome): boolean
  {
    return outcome.grantee.granteeKind === GranteeKind.assistant
      && !(outcome.operation === GrantAction.grant && outcome.phase === AccessPhase.Saved);
  }
  /** Distinguish saved grants and removals from access changes still awaiting confirmation. */
  protected label(outcome: AccessOutcome): string
  {
    if (outcome.phase === AccessPhase.Saved)
      return outcome.operation === GrantAction.grant ? '✓' : 'Removed';
    if (outcome.phase === AccessPhase.Applying)
      return 'Applying';
    if (outcome.phase === AccessPhase.Uncertain)
      return 'Outcome unknown';
    if (outcome.phase === AccessPhase.Conflict)
      return 'Review / Refresh';
    return 'Not saved';
  }
}
