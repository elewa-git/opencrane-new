/** @file Show progress through the four steps for adding an integration. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';

const steps = ['Find an app', 'Check tools', 'Tools & access', 'Publish'] as const;

/** Mark the current step for both sighted readers and screen readers. */
@Component({
  selector: 'oc-add-flow-steps',
  templateUrl: './add-flow-steps.component.html',
  styleUrl: './add-flow-steps.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddFlowStepsComponent {
  /** Identify the active step, starting at one. */
  readonly current = input.required<1 | 2 | 3 | 4>();
  protected readonly steps = steps;
}
