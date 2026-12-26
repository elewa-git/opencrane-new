/** @file Present the first-owner form and clear its installation code on submission. */

import { ChangeDetectionStrategy, Component, type OnInit } from '@angular/core';
import { ClaimState } from '../../../../../state/identity/claim.types';
import { ClaimStore } from '../../../../../state/identity/claim.store';

/**
 * Check whether the first owner can submit a claim. Keep the installation code in
 * the password field until submission and leave it out of the page state.
 */
@Component({
  selector: 'oc-claim',
  templateUrl: './claim.component.html',
  styleUrl: './claim.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClaimComponent implements OnInit
{
  /** Share the store's state names with the template. */
  protected readonly state = ClaimState;

  /** Keep a pending claim and its reply separate from any later visit. */
  protected readonly store = new ClaimStore();

  /** Check the account before offering the one-time form. */
  ngOnInit(): void
  {
    void this.store.session();
  }

  /** Clear the code before sending it and leave the field alone during a pending claim. */
  protected async claim(
    event: Event,
    form: HTMLFormElement,
    tokenInput: HTMLInputElement,
  ): Promise<void>
  {
    event.preventDefault();
    if (this.store.pending())
    {
      return;
    }

    const data = new FormData(form);
    const token = tokenInput.value;
    tokenInput.value = '';
    await this.store.claim(token, data.get('displayName'), data.get('email'));
  }
}
