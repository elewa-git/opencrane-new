/** @file Show who can use a tool and let an administrator change the grants. */

import {
  ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, output,
  type OnDestroy, type OnInit,
} from '@angular/core';
import { ToolAudienceStore } from '../../../../../state/tools/access/tool-audience.store';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';

/** Report unfinished choices and refusals to the surrounding policy review. */
@Component({
  selector: 'oc-tool-audience', imports: [SharedStateComponent], templateUrl: './tool-audience.component.html',
  styleUrl: '../../../elements/access-editor.css',
  styles: ['button { max-width: 100%; overflow-wrap: anywhere; }',
    'a { display: inline-flex; align-items: center; min-height: 44px; }',
    'select { min-height: 44px; max-width: 100%; }',
    `label {
      display: inline-flex;
      flex-direction: column;
      gap: 4px;
      max-width: 100%;
      margin: 0 12px 12px 0;
    }`],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolAudienceComponent implements OnInit, OnDestroy {
  /** Identify the integration that owns these permissions. */
  readonly serverId = input.required<string>();
  /** Limit the grants to the named tool when the review selects one. */
  readonly toolName = input('');
  /** Prevent edits when another part of the review is busy. */
  readonly disabled = input(false);
  /** Distinguish an existing publication from the initial review. */
  readonly published = input(false);
  /** Tell the review when the audience selection is ready. */
  readonly ready = output<boolean>();
  /** Tell the review when a grant change still needs confirmation. */
  readonly pendingChange = output<boolean>();
  /** Pass a refusal to the page so it can clear private details. */
  readonly accessEnded = output<Response>();
  protected readonly labels = { member: 'Person', assistant: 'Assistant', team: 'Group' };
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly store = new ToolAudienceStore(this.serverId, this.toolName, this.disabled, {
    focus: this.focus.bind(this),
    pendingChange: this.reportPending.bind(this),
    accessEnded: this.refuseAccess.bind(this),
  });

  /** Report changes in readiness to the surrounding tool review. */
  constructor() {
    effect(this.reportReady.bind(this));
  }

  /** Check any previous permission change before the page offers another. */
  ngOnInit(): void {
    this.store.start();
  }

  /** Stop the audience reads when this visit ends. */
  ngOnDestroy(): void {
    this.store.close();
  }

  /** Tell the parent when a pending change or selection still needs attention. */
  private reportReady(): void {
    this.ready.emit(!this.store.locked() && !this.store.picking());
    this.reportPending(this.store.pending() !== undefined);
  }

  /** Tell the policy page as soon as a permission change starts. */
  private reportPending(pending: boolean): void {
    this.pendingChange.emit(pending);
  }

  /** Pass refusals to the page that controls access to the whole review. */
  private refuseAccess(response: Response): void {
    this.accessEnded.emit(response);
  }

  /** Return keyboard focus to the audience status after an action. */
  private focus(): void {
    const region = this.element.nativeElement.querySelector<HTMLElement>('[role="status"]');
    region?.focus();
  }
}
