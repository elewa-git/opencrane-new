/** @file Offer available ways to recover an exhausted ChatGPT plan. */

import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DraftPayment } from '../../../../../../state/conversations/drafts/session-drafts.types';
import { AiUsage } from '../../../../../../state/conversations/usage/ai-usage';

/** Open plan management or request a switch to the organisation model. */
@Component({
  selector: 'oc-usage-recovery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">
      @if (usage.exhausted() && usage.usage()?.manualResets?.availableCount) {
        Use reset in ChatGPT
      } @else {
        Manage usage
      }
    </a>
    @if (usage.exhausted() && usage.canSwitch() && !closed()) {
      <button type="button" class="switch-organisation" (click)="usage.choose(organisationPayment)">
        Switch to organisation model
      </button>
    }
  `,
  styles: `
    :host { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; }
    a, button {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      color: var(--oc-accent-dark);
      font-size: 13px;
      font-weight: 600;
    }
    a { text-decoration: underline; text-underline-offset: 3px; }
    button {
      padding: 6px 12px;
      border-radius: 10px;
      border: 1px solid var(--oc-border-default);
      background: var(--oc-surface-raised);
    }
    button:hover { background: #edf7f7; }
  `,
})
export class UsageRecoveryComponent
{
  /** Hide the change of payment source for a closed conversation. */
  readonly closed = input.required<boolean>();
  protected readonly organisationPayment = DraftPayment.Organisation;
  protected readonly usage = inject(AiUsage);
}
