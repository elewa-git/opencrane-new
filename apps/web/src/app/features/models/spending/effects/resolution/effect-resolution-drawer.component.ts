/** @file Review an uncertain charge and submit the selected outcome for one call. */

import {
  afterNextRender, ChangeDetectionStrategy, Component, ElementRef,
  inject, Injector, input, output,
} from '@angular/core';
import type { EffectDetail, EffectStatus } from '@opencrane/protocol-models-effects/types';
import { EffectState } from '@opencrane/protocol-models-spending/values';
import { OverlayPanelComponent } from '../../../../../elements/dialogs/overlay-panel.component';
import {
  monthPeriod, utcDateTime,
} from '../../../../../../../state/models/spending/effects/effect-rules';
import { EffectResolutionStore } from '../../../../../../../state/models/spending/effects/effect-resolution.store';
import { EffectEvidenceListComponent } from '../evidence/effect-evidence-list.component';
import { GrainLoaderComponent } from '../../../../../elements/status/loaders/grain-loader.component';
import { money } from '../../../../../../../state/models/spending-money';
import { DrawerReadState, DrawerSubmitState, type ResolutionCommand }
  from '../../../../../../../state/models/spending/spending.types';

/** Connect the selected permit, evidence and confirmation to the spending page. */
@Component({
  selector: 'oc-effect-resolution-drawer',
  imports: [OverlayPanelComponent, EffectEvidenceListComponent, GrainLoaderComponent],
  templateUrl: './effect-resolution-drawer.component.html',
  styleUrl: './effect-resolution-drawer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EffectResolutionDrawerComponent
{
  /** Offer a decision only when the call still needs one. */
  protected readonly calls = EffectState;
  /** Choose the prompt for the latest evidence request. */
  protected readonly reads = DrawerReadState;
  /** Prevent a second save while the first decision is pending. */
  protected readonly submissions = DrawerSubmitState;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** Keep the review attached to the permit selected in the list. */
  readonly permitId = input.required<string>();
  /** Use the row the member originally opened to identify this review. */
  readonly listEffect = input<EffectStatus>();
  /** Show the saved details once they have been checked. */
  readonly effect = input<EffectDetail | undefined>();
  /** Distinguish a read in progress from missing or refused evidence. */
  readonly readState = input.required<DrawerReadState>();
  /** Prevent a second decision while a previous one is being checked. */
  readonly submitState = input.required<DrawerSubmitState>();
  /** Explain the result of the latest read or confirmation. */
  readonly message = input.required<string>();
  /** Return keyboard focus to the original control after the drawer closes. */
  readonly opener = input<HTMLElement>();
  /** Request the latest evidence for this permit. */
  readonly refresh = output<void>();
  /** Pass the reviewed decision to the page that submits it. */
  readonly resolve = output<ResolutionCommand>();
  /** Tell the spending page that the review has closed. */
  readonly dismissed = output<void>();
  protected readonly money = money;
  protected readonly utcDateTime = utcDateTime;
  protected readonly monthPeriod = monthPeriod;
  protected readonly store = new EffectResolutionStore(
    this.effect, this.listEffect, this.readState, this.submitState,
    this.focusFirstInvalidField.bind(this),
  );

  /** Keep the form open for corrections until the draft contains a valid decision. */
  protected onSubmit(event: Event): void
  {
    event.preventDefault();
    const command = this.store.command();
    if (command)
      this.resolve.emit(command);
  }

  /** Notify the page when the drawer closes so it can keep tracking an unfinished save. */
  protected markClosed(): void
  {
    this.dismissed.emit();
  }

  /** Keep the typed amount intact until validation can explain any error. */
  protected setCentsFromEvent(event: Event): void
  {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement)
      this.store.changeCents(inputElement.value);
  }

  /** Read the evidence reference from either form of text control. */
  protected setReferenceFromEvent(event: Event): void
  {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement || inputElement instanceof HTMLTextAreaElement)
    {
      this.store.changeReference(inputElement.value);
    }
  }

  /** Keep the evidence fingerprint as entered until it can be validated. */
  protected setDigestFromEvent(event: Event): void
  {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement || inputElement instanceof HTMLTextAreaElement)
    {
      this.store.changeDigest(inputElement.value);
    }
  }

  /** Record the admin’s explicit confirmation that the call was never sent. */
  protected setNotDispatchedFromEvent(event: Event): void
  {
    const inputElement = event.target;
    if (inputElement instanceof HTMLInputElement)
    {
      this.store.confirmNotDispatched(inputElement.checked);
    }
  }

  /** Wait for validation messages to render before trying to find the first invalid field. */
  private focusFirstInvalidField(): void
  {
    afterNextRender(this.focusError.bind(this), { injector: this.injector });
  }

  /** Focus only a control still present in this drawer. */
  private focusError(): void
  {
    const invalid = this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]');
    invalid?.focus();
  }
}
