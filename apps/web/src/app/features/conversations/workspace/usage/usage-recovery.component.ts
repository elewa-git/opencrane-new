import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { AiUsage } from '../../../../../../state/conversations/usage/ai-usage';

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
      <button type="button" class="switch-organisation" (click)="usage.choose('organisation')">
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
export class UsageRecoveryComponent {
  readonly closed = input.required<boolean>();
  protected readonly usage = inject(AiUsage);
}
