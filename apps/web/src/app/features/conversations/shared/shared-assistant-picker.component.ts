/** @file Show shared assistants and confirm the payer before opening a private session. */
import {
  ChangeDetectionStrategy, Component, ElementRef, inject, viewChild,
  type OnDestroy, type OnInit,
} from '@angular/core';

import type { SessionAssistant } from '@opencrane/protocol-agents-shared/types';
import { ComputerStatus } from '@opencrane/protocol-computers-inventory/status';

import { DialogFocusStore } from '../../../../../state/dialogs/dialog-focus.store';
import { SharedSessionStore } from '../../../../../state/conversations/shared/shared-session.store';
import { SessionStage } from '../../../../../state/conversations/shared/shared-session.types';
import { NAVIGATE } from '../../../core/navigate';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';

/** Explain when the session response has no paying group to show. */
const unavailablePayer = 'Not available';

/** Let the member check which group pays before starting a private conversation. */
@Component({
  selector: 'oc-shared-assistant-picker',
  imports: [SharedStateComponent, OverlayPanelComponent],
  templateUrl: './shared-assistant-picker.component.html',
  styleUrl: './shared-assistant-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SharedAssistantPickerComponent implements OnInit, OnDestroy
{
  private readonly navigate = inject(NAVIGATE);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly statusButton = viewChild<ElementRef<HTMLButtonElement>>('statusButton');

  /** Return to the selected assistant when the payer confirmation closes. */
  protected readonly selectionFocus = new DialogFocusStore();
  protected readonly status = ComputerStatus;
  protected readonly stage = SessionStage;
  protected readonly store = new SharedSessionStore({
    focusHeading: this.focusHeading.bind(this),
    focusPendingStatus: this.scheduleFocus.bind(this),
    openSession: this.openSession.bind(this),
  });

  /** Load the choices for the signed-in member. */
  ngOnInit(): void
  {
    void this.store.load();
  }

  /** Ignore replies and focus changes after the member leaves. */
  ngOnDestroy(): void
  {
    this.store.close();
    this.selectionFocus.release();
  }

  /** Return focus to the original choice when the member cancels. */
  protected openSelection(assistant: SessionAssistant, opener: Event): void
  {
    const target = opener.currentTarget;
    if (target instanceof HTMLButtonElement)
    {
      this.selectionFocus.remember(target);
      this.store.select(assistant);
    }
  }

  /** Explain the current computer state to the member. */
  protected statusLabel(assistant: SessionAssistant): string
  {
    if (assistant.status === this.status.ready)
      return 'Ready';
    if (this.isStarting(assistant))
      return 'Setting up';
    if (assistant.status === this.status.lost)
      return 'Computer lost';
    if (assistant.status === this.status.retired)
      return 'Removed';
    return 'Paused';
  }

  /** Identify the fixed payer on both the list and the confirmation sheet. */
  protected payerId(assistant: SessionAssistant): string
  {
    return assistant.payingGroupId ?? unavailablePayer;
  }

  /** Tell the member why a session may have to wait. */
  protected availabilityMessage(assistant: SessionAssistant): string
  {
    if (assistant.status === this.status.lost)
      return 'The computer is lost. Your session will wait until it recovers.';
    if (this.isStarting(assistant))
      return 'The computer is still being set up. Your session will wait until it is ready.';
    return 'The computer is paused. Your session will wait until it is available.';
  }

  /** Both allocation and startup keep the member waiting for the computer. */
  private isStarting(assistant: SessionAssistant): boolean
  {
    return assistant.status === this.status.claiming || assistant.status === this.status.starting;
  }

  /** Use the confirmed session id in the workspace address. */
  private openSession(conversationId: string): void
  {
    this.navigate(`/workspace?conversation=${encodeURIComponent(conversationId)}`);
  }

  /** Move focus out of a control that disappeared. */
  private focusHeading(): void
  {
    const heading = this.heading();
    heading?.nativeElement.focus();
  }

  /** Wait for Angular to display the next action before moving focus. */
  private scheduleFocus(): void
  {
    this.selectionFocus.focusOnFrame(this.focusPendingStatus.bind(this));
  }

  /** Offer the next status check or return focus to the list. */
  private focusPendingStatus(): void
  {
    const target = this.statusButton() ?? this.heading();
    target?.nativeElement.focus();
  }
}
