/** @file Connect the tool request form and review list to the current visit. */

import { afterNextRender, ChangeDetectionStrategy, Component, type ElementRef, inject,
  Injector, input, viewChild, type OnInit, type OnDestroy } from '@angular/core';
import type { AddonRequestRow } from '@opencrane/protocol/addon-requests/types';
import { AddonOutcome }
  from '../../../../../../state/tools/register/requests/addon-decision.types';
import { AddonRequestsStore } from '../../../../../../state/tools/register/requests/addon-requests.store';

/** Show a member’s requests or the administrator’s queue and focus the next form field. */
@Component({
  selector: 'oc-addon-requests',
  templateUrl: './addon-requests.component.html',
  styleUrl: './addon-requests.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddonRequestsComponent implements OnInit, OnDestroy
{
  protected readonly AddonOutcome = AddonOutcome;

  /** Request the organisation queue when the surrounding page is for administrators. */
  readonly admin = input(false);
  private readonly appName = viewChild<ElementRef<HTMLInputElement>>('appName');
  private readonly purpose = viewChild<ElementRef<HTMLTextAreaElement>>('purpose');
  private readonly injector = inject(Injector);
  protected readonly store = new AddonRequestsStore(this.admin, this.scheduleFocus.bind(this));

  /** Read the current person’s requests or the administrator’s queue. */
  ngOnInit(): void
  {
    void this.store.load();
  }

  /** Cancel outstanding reads and writes when the panel closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Let My tools disable shortcuts while a request cannot be started. */
  canRequest(): boolean
  {
    return this.store.canRequest();
  }

  /** Pass the member’s choice from My tools to this request form. */
  prepareRequest(name: string): void
  {
    this.store.prepareRequest(name);
  }

  /** Wait for the suggested name to appear before placing the cursor. */
  private scheduleFocus(): void
  {
    afterNextRender(this.focusRequest.bind(this), { injector: this.injector });
  }

  /** Skip a prefilled name and put the cursor where the member can describe the task. */
  private focusRequest(): void
  {
    const field = this.appName()?.nativeElement;
    if (field && !field.value.trim())
      field.focus();
    else
    {
      const purpose = this.purpose()?.nativeElement;
      purpose?.focus();
    }
  }

  /** Read only the submitted form and ignore clicks while saving. */
  protected async submit(event: Event): Promise<void>
  {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement) || this.store.busy()) {
      return;
    }
    const form = event.target;
    const fields = new FormData(form);
    await this.store.submit(fields);
  }

  /** Show when the person submitted the request. */
  protected requestedTime(row: AddonRequestRow): string
  {
    const requestedAt = new Date(row.requestedAt);
    return requestedAt.toLocaleString('en-GB');
  }
}
