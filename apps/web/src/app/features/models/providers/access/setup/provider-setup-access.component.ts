/** @file Show the recipients of each model selected during provider setup. */

import { ChangeDetectionStrategy, Component, effect, input, output } from '@angular/core';
import { SetupProgress } from '../../../../../../../state/models/providers/setup/provider-setup.types';
import { ModelAccessEditorComponent } from '../model-access-editor.component';
import {
  ProviderSetupAccessStore,
} from '../../../../../../../state/models/providers/access/setup/provider-setup-access.store';
import { ProviderKind, type ProviderRow } from '../../../../../../../state/models/providers/requests/provider.types';
import {
  AccessPhase, type AccessOutcome,
} from '../../../../../../../state/models/providers/access/model-access.types';
import { formatTime, providerFacts } from '../../../../../../../state/models/providers/setup/provider-display';
import { GranteeKind, GrantAction } from '../../../../../../../state/access/grant.types';

const grantAdded = '✓';
const grantRemoved = 'Removed';

/** Keep access editors open while the admin checks the remaining models. */
@Component({
  selector: 'oc-provider-setup-access',
  imports: [ModelAccessEditorComponent],
  templateUrl: './provider-setup-access.component.html',
  styleUrl: './provider-setup-access.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProviderSetupAccessComponent
{
  /** List the model ids selected for this connection. */
  readonly models = input<string[]>([]);
  /** Show the saved connection details when setup finishes. */
  readonly provider = input<ProviderRow>();
  /** Start loading access only when the admin reaches this step. */
  readonly active = input(false);
  /** Replace the editors with the setup summary once the admin finishes. */
  readonly done = input(false);
  /** Identify the provider revision at which the models were saved. */
  readonly modelsRevision = input<number>();
  /** Report models with outstanding changes before the admin removes one. */
  readonly pendingModels = output<string[]>();
  /** Tell the parent page to clear the connection when permission ends. */
  readonly lostAccess = output<void>();
  protected readonly store = new ProviderSetupAccessStore();
  protected readonly progress = SetupProgress;
  protected readonly kinds = ProviderKind;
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
      this.store.start();
  }
  /** Prevent model removal while any recipient still needs confirmation. */
  protected record(outcome: AccessOutcome): void
  {
    const pending = this.store.record(outcome);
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
      return outcome.operation === GrantAction.grant ? grantAdded : grantRemoved;
    if (outcome.phase === AccessPhase.Applying)
      return 'Applying';
    if (outcome.phase === AccessPhase.Uncertain)
      return 'Outcome unknown';
    if (outcome.phase === AccessPhase.Conflict)
      return 'Review / Refresh';
    return 'Not saved';
  }
}
