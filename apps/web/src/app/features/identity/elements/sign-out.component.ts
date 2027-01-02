/** @file End a member’s session with the same browser form on every page. */

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrowserSessionStore } from '../../../../../state/identity/browser-session.store';

/** Stop private updates in all tabs before the browser submits sign-out. */
@Component({
  selector: 'oc-sign-out',
  template: `
    <form method="post" action="/auth/logout" enctype="text/plain" (submit)="signOut()">
      <button type="submit" class="secondary">Sign out</button>
    </form>
  `,
  styles: `
    :host { display: block; }
    form { margin: 0; }
    button { width: 100%; font: inherit; font-size: 13px; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignOutComponent
{
  private readonly session = inject(BrowserSessionStore);

  /** Stop protected replies in each tab before the browser submits the sign-out form. */
  protected signOut(): void
  {
    this.session.signOut();
  }
}
