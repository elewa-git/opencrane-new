/** @file Review the provider and requested permissions before an external sign-in. */

import { ChangeDetectionStrategy, Component, input, output,
  type OnInit, type OnDestroy } from '@angular/core';
import { PersonalOAuthStore } from '../../../../../../state/tools/personal/oauth/personal-oauth.store';

/** Offer the member a sign-in and resume the saved attempt on return. */
@Component({
  selector: 'oc-personal-oauth',
  templateUrl: './personal-oauth.component.html',
  styleUrl: './personal-oauth.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalOAuthComponent implements OnInit, OnDestroy {
  /** Identify the integration whose sign-in the store should check. */
  readonly serverId = input.required<string>();
  /** Tell the app list when the connection changes. */
  readonly changed = output();
  private readonly notify = this.changed.emit.bind(this.changed);
  protected readonly store = new PersonalOAuthStore(this.serverId, this.notify);

  /** Check the sign-in saved for this server when the member returns. */
  ngOnInit(): void {
    this.store.start();
  }

  /** Release the consent timer and pending requests when leaving the page. */
  ngOnDestroy(): void {
    this.store.close();
  }
}
