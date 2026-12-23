import { ChangeDetectionStrategy, Component, input } from '@angular/core';

const steps = ['Find an app', 'Check tools', 'Tools & access', 'Publish'] as const;

@Component({
  selector: 'oc-add-flow-steps',
  templateUrl: './add-flow-steps.html',
  styleUrl: './add-flow-steps.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddFlowSteps {
  readonly current = input.required<1 | 2 | 3 | 4>();
  protected readonly steps = steps;
}
