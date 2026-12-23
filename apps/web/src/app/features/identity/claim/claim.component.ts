import { ChangeDetectionStrategy, Component, type OnInit } from '@angular/core';
import { ClaimStore } from '../../../../../state/identity/claim.store';

@Component({
  selector: 'oc-claim', templateUrl: './claim.component.html', styleUrl: '../../../elements/entry-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClaimComponent implements OnInit {
  protected readonly store = new ClaimStore();

  /** Check the account before offering the one-time form. */
  ngOnInit(): void {
    void this.store.session();
  }

  /** Clear the code before sending it and leave the field alone during a pending claim. */
  protected async claim(event: Event, form: HTMLFormElement, tokenInput: HTMLInputElement): Promise<void> {
    event.preventDefault();
    if (this.store.pending()) return;
    const data = new FormData(form);
    const token = tokenInput.value;
    tokenInput.value = '';
    await this.store.claim(token, data.get('displayName'), data.get('email'));
  }
}
