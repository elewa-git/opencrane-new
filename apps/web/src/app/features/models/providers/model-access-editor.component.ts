import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output, type OnDestroy } from '@angular/core';
import { HingeDrawer } from '../../../ui/hinge-drawer';
import type { TaskRouting } from '../../../../../state/models/providers/provider.types';
import { ModelAccessStore } from '../../../../../state/models/providers/model-access.store';
import type { AccessOutcome, Kind, Phase } from '../../../../../state/models/providers/model-access.types';

@Component({
  selector: 'oc-model-access-editor', imports: [HingeDrawer, NgTemplateOutlet],
  templateUrl: './model-access-editor.component.html', styleUrl: '../../../elements/access-editor.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelAccessEditor implements OnDestroy
{
  readonly inlineModel = input('');
  readonly outcome = output<AccessOutcome>();
  readonly denied = input(false);
  readonly routing = input<TaskRouting>({});
  readonly lostAccess = output<void>();

  protected readonly store = new ModelAccessStore(
    this.inlineModel, this.denied, this.routing,
    this.lostAccess.emit.bind(this.lostAccess), this.outcome.emit.bind(this.outcome),
  );
  /** Tell the registry when to refresh the edited model. */
  readonly opened = this.store.opened;
  protected readonly kinds: Kind[] = ['member', 'team', 'assistant'];
  protected readonly glyphs = { member: '♙', team: '♧', assistant: '▲' };
  protected readonly labels = { member: 'Person', team: 'Group', assistant: 'Assistant' };
  protected readonly messages: Record<Phase, string> = {
    ready: '', loading: 'Loading access…', applying: 'Applying', saved: 'Saved',
    conflict: 'Access changed. Review before saving.', unavailable: 'Nothing changed',
    unknown: 'Outcome unknown', access: 'Access lost. Details cleared.',
    failed: 'Access could not be loaded.', no_effect: 'Nothing to remove',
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
