/** @file Present registry results so the admin can choose an address to review. */
import { ChangeDetectionStrategy, Component, output, type OnDestroy } from '@angular/core';
import { RegistrySearchStore } from '../../../../../../state/tools/installation/registry-search.store';

/** Keep the search separate from the decision to register a tool server. */
@Component({
  selector: 'oc-registry-search',
  templateUrl: './registry-search.component.html',
  styleUrl: './registry-search.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegistrySearchComponent implements OnDestroy
{
  /** Send the selected address to the parent for review before registration. */
  readonly chosen = output<string>();
  /** Tell the parent to close installation details if access ends. */
  readonly accessLost = output<void>();
  protected readonly store = new RegistrySearchStore(this.refuseAccess.bind(this));

  /** Cancel the registry lookup when the search closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Keep the installation form open while searching for an address. */
  protected async search(event: Event): Promise<void>
  {
    event.preventDefault();
    await this.store.search();
  }

  /** Ask the parent to hide installation details if access ends. */
  private refuseAccess(): void
  {
    this.accessLost.emit();
  }
}
