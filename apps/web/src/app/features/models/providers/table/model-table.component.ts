import { ChangeDetectionStrategy, Component, input, output, type OnDestroy } from '@angular/core';
import { ModelTableStore } from '../../../../../../state/models/providers/table/model-table.store';
import type { Denial } from '../../../../../../state/models/providers/table/model-table.types';
import { GrantProjection, type ProviderRow, type TaskRouting } from '../../../../../../state/models/providers/requests/provider.types';

@Component({
  selector: 'oc-model-table', templateUrl: './model-table.component.html', styleUrl: './model-table.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelTableComponent implements OnDestroy
{
  readonly providers = input.required<ProviderRow[]>();
  readonly registry = input.required<string[]>();
  readonly routing = input.required<TaskRouting>();
  readonly editorOpened = input(false);
  readonly access = output<{ model: string; opener: HTMLElement }>();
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
