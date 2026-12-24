/** @file Display the active Memory visit and pass the member’s actions to the panel store. */
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  untracked,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import {
  MemoryFactKind, MemoryReadStatus, MemoryScopeKind,
} from '@opencrane/protocol-memory-reads/values';
import {
  savedDate,
  scopeAudience,
  scopeName,
  sourceLink,
} from '../../../../state/memory/requests/memory-panel-reads';
import { MemoryFocusStore } from '../../../../state/memory/focus/memory-focus.store';
import { MemoryPanelStore } from '../../../../state/memory/memory-panel.store';
import { DetailState, ListState, ScopeState } from '../../../../state/memory/memory-panel.types';
import { SaveState } from '../../../../state/memory/save/memory-save.types';
import { Overlay } from '../../elements/dialogs/overlay/overlay';
import {
  factContextLabel,
  factKindLabel,
  focusAfterForget,
  scopeKeydown,
  storeKindFromEvent,
} from './memory-controls';
import { MemoryEditComponent } from './edit/memory-edit.component';
import { MemoryForgetComponent } from './forget/memory-forget.component';
import type { ForgetTarget } from './forget/memory-forget.types';

/** Connect the session to Memory and display the stores for each permitted action. */
@Component({
  selector: 'oc-memory-panel',
  imports: [Overlay, MemoryForgetComponent, MemoryEditComponent],
  templateUrl: './memory-panel.component.html',
  styleUrl: './memory-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemoryPanelComponent implements OnDestroy
{
  /** Request the collections available in this group. */
  readonly groupId = input<string | undefined>();
  /** Request any permitted notes for the selected assistant. */
  readonly assistantId = input<string | undefined>();
  /** Start a fresh visit when the requesting person changes. */
  readonly requesterId = input<string | undefined>();
  /** Clear private details when the workspace refuses access. */
  readonly accessDenied = input(false);

  protected readonly editor = viewChild(MemoryEditComponent);
  protected readonly detailFocus = new MemoryFocusStore();
  protected readonly saveFocus = new MemoryFocusStore();
  protected readonly panel = new MemoryPanelStore<HTMLElement>(this.releaseFocus.bind(this));
  protected readonly saveForm = this.panel.saveForm;
  protected readonly MemoryFactKind = MemoryFactKind;
  protected readonly sourceLinkLabel = 'Open source conversation';
  protected readonly sourceWithoutLinkLabel = 'Source available';
  protected readonly factContextLabel = factContextLabel;
  protected readonly factKindLabel = factKindLabel;
  protected readonly MemoryReadStatus = MemoryReadStatus;
  protected readonly MemoryScopeKind = MemoryScopeKind;
  protected readonly ScopeState = ScopeState;
  protected readonly ListState = ListState;
  protected readonly DetailState = DetailState;
  protected readonly SaveState = SaveState;
  protected readonly scopeName = scopeName;
  protected readonly scopeAudience = scopeAudience;
  protected readonly savedDate = savedDate;
  protected readonly sourceLink = sourceLink;
  protected readonly scopeKeydown = scopeKeydown;

  /** Make the parent session the only trigger for a new visit. */
  constructor()
  {
    effect(this.visit.bind(this));
  }

  /** A requester change invalidates the visit even when the scope ids are the same. */
  private visit(): void
  {
    const context = {
      groupId: this.groupId(),
      assistantId: this.assistantId(),
      requesterId: this.requesterId(),
      accessDenied: this.accessDenied(),
    };
    const start = this.panel.visit.bind(this.panel, context);
    void untracked(start);
  }

  /** Cancel requests and discard protected content on leaving the panel. */
  ngOnDestroy(): void
  {
    this.panel.revoke();
  }

  /** Keep focus from returning to a control in an earlier visit. */
  private releaseFocus(): void
  {
    this.detailFocus.release();
    this.saveFocus.release();
  }

  /** Forward the native search field to the current visit. */
  protected queryChanged(event: Event): void
  {
    if (event.target instanceof HTMLInputElement)
      this.panel.queryChanged(event.target.value);
  }

  /** Remember where to restore focus when the detail closes. */
  protected openFact(fact: MemoryFact, event: Event): void
  {
    if (event.currentTarget instanceof HTMLElement)
      this.detailFocus.remember(event.currentTarget);
    void this.panel.openFact(fact);
  }

  /** Release the focus target after the detail dialog closes. */
  protected detailOverlayClosed(): void
  {
    this.panel.closeDetail();
    this.detailFocus.closed();
  }

  /** Keep the active editor in place until its reply is known. */
  protected openForget(event: Event): void
  {
    const editor = this.editor();
    if (editor?.changePending())
      return;
    if (event.currentTarget instanceof HTMLElement)
      this.panel.openForget(event.currentTarget);
  }

  /** Wait for the next row to render before restoring keyboard focus. */
  protected forgetAccepted(target: ForgetTarget): void
  {
    const index = this.panel.forgetAccepted(target);
    if (index === undefined)
      return;
    const restore = focusAfterForget.bind(null, index);
    this.detailFocus.restoreAfterRender(restore);
  }

  /** Return focus to the button that opened this form. */
  protected openStore(event?: Event): void
  {
    if (event?.currentTarget instanceof HTMLElement)
      this.saveFocus.remember(event.currentTarget);
    this.panel.openStore();
  }

  /** Release the focus target after the dialog closes. */
  protected storeOverlayClosed(): void
  {
    this.saveForm.cancel();
    this.saveFocus.closed();
  }

  /** Forward text from the native control. */
  protected storeTextChanged(event: Event): void
  {
    if (event.target instanceof HTMLTextAreaElement)
      this.saveForm.changeText(event.target.value);
  }

  /** Accept only the choices offered by the form. */
  protected storeKindChanged(event: Event): void
  {
    const kind = storeKindFromEvent(event);
    if (kind)
      this.saveForm.changeKind(kind);
  }
}
