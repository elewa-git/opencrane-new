/** @file List configured models and show where people and assistants use them. */

import { ChangeDetectionStrategy, Component, input, output, type OnDestroy } from '@angular/core';
import { ModelTableStore } from '../../../../../../state/models/providers/table/model-table.store';
import type { Denial } from '../../../../../../state/models/providers/table/model-table.types';
import { GrantProjection, type ProviderRow, type TaskRouting } from '../../../../../../state/models/providers/requests/provider.types';

/** Open the grant editor for a model and refresh its row after the editor closes. */
@Component({
  selector: 'oc-model-table', templateUrl: './model-table.component.html', styleUrl: './model-table.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelTableComponent implements OnDestroy
{
  /** List the connections whose selected models appear in the table. */
  readonly providers = input.required<ProviderRow[]>();
  /** Identify the models still offered in the registry. */
  readonly registry = input.required<string[]>();
  /** Show which tasks use each model. */
  readonly routing = input.required<TaskRouting>();
  /** Wait for the grant editor to close before refreshing the selected row. */
  readonly editorOpened = input(false);
  /** Send the selected model and the button that should regain focus. */
  readonly access = output<{ model: string; opener: HTMLElement }>();
  /** Report the refusal so the page can remove restricted information. */
  readonly lostAccess = output<Denial>();
  /** Mark a saved grant that is still being applied. */
  protected readonly projection = GrantProjection;
  protected readonly store = new ModelTableStore(
    this.providers, this.registry, this.routing, this.editorOpened,
    this.lostAccess.emit.bind(this.lostAccess),
  );

  /** Stop all model checks when the table leaves the page. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Remember the model to refresh and give the drawer its return target. */
  protected openAccess(model: string, opener: HTMLElement): void
  {
    this.store.rememberModel(model);
    this.access.emit({ model, opener });
  }
}
