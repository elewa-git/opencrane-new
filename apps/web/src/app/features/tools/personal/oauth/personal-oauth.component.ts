import { ChangeDetectionStrategy, Component, input, output,
  type OnInit, type OnDestroy } from '@angular/core';
import { PersonalOAuthStore } from '../../../../../../state/tools/personal/oauth/personal-oauth.store';

@Component({
  selector: 'oc-personal-oauth',
  templateUrl: './personal-oauth.component.html',
  styleUrl: './personal-oauth.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalOAuthComponent implements OnInit, OnDestroy {
  readonly serverId = input.required<string>();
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
