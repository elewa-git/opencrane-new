/** @file Show the organisation’s saved web domains and edit them as a list. */

import { ChangeDetectionStrategy, Component, type OnInit, type OnDestroy } from '@angular/core';
import { WebDomainsStore } from '../../../../../../state/tools/access/web/web-domains.store';

/** Pass edits to the domain store and stop pending requests when the page closes. */
@Component({
  selector: 'oc-web-domains',
  templateUrl: './web-domains.component.html',
  styles: `:host { display: block; margin-block: 2rem; }
    section { border: 1px solid var(--line, #ddd); border-radius: .5rem; padding: 1.25rem; }
    form { display: grid; gap: .75rem; max-width: 40rem; }
    textarea { width: 100%; min-height: 6rem; box-sizing: border-box; padding: .75rem; }
    button { padding: .65rem 1rem; } .actions { display: flex; gap: .75rem; flex-wrap: wrap; }
    p { overflow-wrap: anywhere; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WebDomainsComponent implements OnInit, OnDestroy {
  protected readonly store = new WebDomainsStore();

  /** Load the saved domain list before opening the editor. */
  ngOnInit(): void {
    void this.store.load();
  }

  /** Stop outstanding requests when the settings page closes. */
  ngOnDestroy(): void {
    this.store.close();
  }

  /** Keep the draft in step with the domain text area. */
  protected edit(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) {
      this.store.edit(event.target.value);
    }
  }

  /** Submit the current list without navigating away from the editor. */
  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    await this.store.save();
  }
}
