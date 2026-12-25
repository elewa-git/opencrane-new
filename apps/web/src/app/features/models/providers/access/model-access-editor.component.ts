/** @file Let an administrator review who can use a model and update individual grants. */

import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output, type OnDestroy } from '@angular/core';
import { OverlayPanelComponent } from '../../../../elements/dialogs/overlay-panel.component';
import { type TaskRouting } from '../../../../../../state/models/providers/requests/provider.types';
import { isGranted } from '../../../../../../state/models/providers/table/model-usage';
import { ModelAccessStore } from '../../../../../../state/models/providers/access/model-access.store';
import {
  AccessPhase, type AccessOutcome, type Kind,
} from '../../../../../../state/models/providers/access/model-access.types';
import { GranteeKind, GrantAction } from '../../../../../../state/access/grant.types';

/** Connect the selected model and current access to the grant editor. */
@Component({
  selector: 'oc-model-access-editor', imports: [OverlayPanelComponent, NgTemplateOutlet],
  templateUrl: './model-access-editor.component.html', styleUrl: './model-access-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelAccessEditorComponent implements OnDestroy
{
  /** Identify a model already selected by the containing page. */
  readonly inlineModel = input('');
  /** Report the saved access change to the registry. */
  readonly outcome = output<AccessOutcome>();
  /** Stop showing grant controls after the page loses access. */
  readonly denied = input(false);
  /** Show which tasks depend on the selected model. */
  readonly routing = input<TaskRouting>({});
  /** Ask the page to clear protected details when access is refused. */
  readonly lostAccess = output<void>();

  protected readonly store = new ModelAccessStore(
    this.inlineModel, this.denied, this.routing,
    this.lostAccess.emit.bind(this.lostAccess), this.outcome.emit.bind(this.outcome),
  );
  /** Tell the registry when to refresh the edited model. */
  readonly opened = this.store.opened;
  /** Choose the correct recovery control for the current request. */
  protected readonly phases = AccessPhase;
  /** Send the same action the person selected. */
  protected readonly grantActions = GrantAction;
  /** Offer removal only for a recipient who already has a grant. */
  protected readonly isGranted = isGranted;
  protected readonly kinds: Kind[] = [GranteeKind.member, GranteeKind.team, GranteeKind.assistant];
  protected readonly glyphs = { member: '♙', team: '♧', assistant: '▲' };
  protected readonly labels = { member: 'Person', team: 'Group', assistant: 'Assistant' };
  protected readonly messages: Record<AccessPhase, string> = {
    [AccessPhase.Ready]: '',
    [AccessPhase.Loading]: 'Loading access…',
    [AccessPhase.Applying]: 'Applying',
    [AccessPhase.Saved]: 'Saved',
    [AccessPhase.Conflict]: 'Access changed. Review before saving.',
    [AccessPhase.Unavailable]: 'Nothing changed',
    [AccessPhase.Uncertain]: 'Outcome unknown',
    [AccessPhase.AccessLost]: 'Access lost. Details cleared.',
    [AccessPhase.Failed]: 'Access could not be loaded.',
    [AccessPhase.NoEffect]: 'Nothing to remove',
  };

  /** Return focus to the control that opened the drawer for this model. */
  open(model: string, opener?: HTMLElement): Promise<void>
  {
    return this.store.open(model, opener);
  }

  /** Stop this visit’s requests while keeping the saved command available for recovery. */
  close(): void
  {
    this.store.close();
  }

  /** Cancel outstanding work when the editor leaves the page. */
  ngOnDestroy(): void
  {
    this.close();
  }
}
