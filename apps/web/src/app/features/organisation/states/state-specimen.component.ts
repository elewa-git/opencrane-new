/** @file Render examples of status messages and loading indicators outside the main menus. */

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { PresentationState } from '../../../core/presentation.types';
import { Crease, DogEar } from '../../../elements/appearance/paper';
import { FlutterLoaderComponent } from '../../../elements/status/loaders/flutter-loader.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { FoldLoaderComponent } from '../../../elements/status/loaders/fold-loader.component';

interface StateExample {
  kind: PresentationState;
  message: string;
  need: string;
  interaction: string;
  safe?: boolean;
  evidenceAt?: string;
  timestamp?: string;
  changeReference?: string;
}

const EXAMPLES: readonly StateExample[] = [
  {
    kind: PresentationState.NotConfigured, message: 'Not configured — no connection set up',
    need: 'What is missing and who can configure it', interaction: 'Start setup',
  },
  {
    kind: PresentationState.Draft, message: 'Draft — steps 1–2 of 4 saved',
    need: 'Saved draft or unsent input; name what is missing', interaction: 'Continue',
  },
  {
    kind: PresentationState.Checking, message: 'Checking the tool list…', changeReference: 'chg_7F3K',
    need: 'Which step is underway; keep the original reference',
    interaction: 'Wait — no duplicate submit',
  },
  {
    kind: PresentationState.Ready, message: 'Ready — tool list checked for this connection',
    evidenceAt: '2026-10-04T08:40:00Z', need: 'Dated evidence for this particular fact',
    interaction: 'Manage',
  },
  {
    kind: PresentationState.Failed, message: 'Failed — validation stopped before the change', safe: true,
    need: 'Server evidence that nothing changed', interaction: 'Try again',
  },
  {
    kind: PresentationState.Unknown, message: 'Outcome unknown — we could not confirm the change', changeReference: 'chg_7F3K',
    need: 'Read evidence for the original operation', interaction: 'Check status — never resubmit',
  },
  {
    kind: PresentationState.AccessChanged, message: 'Access changed — the Owner or Admin role is needed',
    need: 'Clear protected data and ignore late replies', interaction: 'Ask an admin',
  },
  {
    kind: PresentationState.Paused, message: 'Paused — tool definitions changed',
    need: 'Explain the cause and authorised resume path', interaction: 'Review changes',
  },
  {
    kind: PresentationState.Blocked, message: 'Blocked — unreviewed tools cannot be called',
    need: 'A safe reason and remedy', interaction: 'Review tools',
  },
  {
    kind: PresentationState.Removed, message: 'Removed — connection history kept',
    need: 'Retained history is explicit', interaction: 'New reviewed setup',
  },
  {
    kind: PresentationState.Waiting, message: 'Waiting for the scheduled check', timestamp: '2026-10-04T10:00:00Z',
    need: 'An actual timestamp with timezone', interaction: 'Read status',
  },
];

/** Compare status text, visual cues and available actions without saving a change. */
@Component({
  selector: 'oc-state-specimen',
  imports: [
    SharedStateComponent, Crease, DogEar,
    FlutterLoaderComponent, GrainLoaderComponent, FoldLoaderComponent,
  ],
  templateUrl: './state-specimen.component.html',
  styleUrl: './state-specimen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StateSpecimenComponent
{
  protected readonly examples = EXAMPLES;
}
