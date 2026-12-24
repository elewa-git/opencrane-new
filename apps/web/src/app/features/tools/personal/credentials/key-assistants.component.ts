/** @file Collect assistant choices for one personal account. */

import { ChangeDetectionStrategy, Component, input, output,
  type OnChanges, type OnDestroy, type OnInit, type SimpleChanges } from '@angular/core';
import { KeyAssistantsStore } from '../../../../../../state/tools/personal/credentials/key-assistants.store';

/** Keep the saved choices visible while the store confirms a change. */
@Component({
  selector: 'oc-key-assistants',
  template: `<fieldset [disabled]="store.busy() || !store.currentKey() || store.pending() || !store.settings()">
    <legend>Assistants that may use this connection</legend>
    @for (assistant of store.assistants(); track assistant.assistantId) {
      <label><input type="checkbox" [checked]="store.allowed().includes(assistant.assistantId)"
        (change)="toggle(assistant.assistantId, $event)" /> {{ assistant.name }}</label>
    }
  </fieldset>
  @if (!store.currentKey()) { <p>You can change assistant access for the selected account.</p> }
  @if (store.message()) { <p role="status">{{ store.message() }}</p> }
  @if (store.pending()) {
    <button type="button" (click)="store.checkStatus()" [disabled]="store.busy()">Check change status</button>
  }`,
  styles: `:host { display: block; margin-block: 1rem; }
    fieldset { min-width: 0; border: 1px solid var(--border, #ddd); border-radius: .5rem; }
    label { display: flex; align-items: center; gap: .5rem; padding: .65rem; }
    input { width: 1.1rem; height: 1.1rem; flex: 0 0 auto; }
    p, legend { overflow-wrap: anywhere; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeyAssistantsComponent implements OnInit, OnDestroy, OnChanges
{
  /** Identify the integration that will use the account. */
  readonly serverId = input.required<string>();
  /** Identify the saved profile whose assistant choices are on screen. */
  readonly profileId = input.required<string>();
  /** Check each change against the version of the profile the member saw. */
  readonly profileRevision = input.required<number>();
  /** Allow changes only for the selected account. */
  readonly selected = input.required<boolean>();
  /** Reload the choices when the surrounding page refreshes its profiles. */
  readonly refreshVersion = input(0);
  /** Tell the account list when the store confirms a new selection. */
  readonly changed = output();
  private readonly notify = this.changed.emit.bind(this.changed);
  protected readonly store = new KeyAssistantsStore(
    this.serverId, this.profileId, this.profileRevision, this.selected, this.notify,
  );

  /** Check for a pending choice before showing the saved list. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Refresh consent with the profile list after the page asks for new results. */
  ngOnChanges(changes: SimpleChanges<KeyAssistantsComponent>): void
  {
    if (changes['refreshVersion']?.firstChange === false)
    {
      void this.store.load();
    }
  }

  /** Cancel pending requests when this assistant panel closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Let the checkbox show the last saved value until a change is confirmed. */
  protected async toggle(assistantId: string, event: Event): Promise<void>
  {
    if (!(event.target instanceof HTMLInputElement))
    {
      return;
    }
    const checkbox = event.target;
    /** Show the saved value before the request leaves the page. */
    function restore(saved: boolean): void
    {
      checkbox.checked = saved;
    }
    await this.store.toggle(assistantId, checkbox.checked, restore);
  }
}
