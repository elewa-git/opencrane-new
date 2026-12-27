/** @file Keep focus requests until the workspace can safely apply them to a visible control. */

import { signal } from '@angular/core';
import { computerStateSchema } from '@opencrane/protocol-chat-feed';
import type { ComputerState } from '@opencrane/protocol-chat-feed/types';

/** Remember the focus target for the current visit without moving focus in the browser. */
export class WorkspaceFocusStore
{
  private readonly opener = signal<HTMLElement | undefined>(undefined);
  private toolId = '';
  private composerAfterNavigation = false;
  private composerAfterRecovery = false;
  private previousComputer: ComputerState;
  private accessNotice = false;
  private unavailableShown = false;

  /** Return to the original tool control when the member closes the details. */
  readonly toolOpener = this.opener.asReadonly();

  /** Only a transition into recovery can request a return to the message box. */
  constructor(computer: ComputerState)
  {
    this.previousComputer = computer;
  }

  /** Wait for the selected chat and any phone menus before returning to the composer. */
  requestComposer(): void
  {
    this.composerAfterNavigation = true;
  }

  /** A new draft can take focus immediately if the phone menu is already closed. */
  beginDraft(menuOpen: boolean): void
  {
    this.composerAfterNavigation = menuOpen;
  }

  /** Leave focus with the active dialog until navigation has completed. */
  get composerPending(): boolean
  {
    return this.composerAfterNavigation;
  }

  /** Consume a navigation request just before the browser focuses the message box. */
  finishNavigation(): void
  {
    this.composerAfterNavigation = false;
  }

  /** Delay the jump into the transcript while a mobile drawer covers it. */
  requestTool(id: string): void
  {
    this.toolId = id;
  }

  /** A later drawer close must never repeat the same jump. */
  takeTool(): string
  {
    const id = this.toolId;
    this.toolId = '';
    return id;
  }

  /** Retain the control only while the corresponding request is open. */
  openTool(opener: HTMLElement): void
  {
    this.opener.set(opener);
  }

  /** Drop the previous opener when a tool disappears or the member loses access. */
  closeTool(): void
  {
    this.opener.set(undefined);
  }

  /** On access loss, return to the notice instead of the protected tool. */
  accessLost(): void
  {
    this.closeTool();
    this.accessNotice = true;
  }

  /** Announce a refusal only once, after the protected content has been removed. */
  takeAccessNotice(): boolean
  {
    const requested = this.accessNotice;
    this.accessNotice = false;
    return requested;
  }

  /** Focus an unavailable link once per failed visit, even across repeated renders. */
  showUnavailable(unavailable: boolean): boolean
  {
    const newlyUnavailable = unavailable && !this.unavailableShown;
    this.unavailableShown = unavailable;
    return newlyUnavailable;
  }

  /** Remember if recovery interrupted typing without overwriting it on later status updates. */
  observeRecovery(computer: ComputerState, typing: boolean): void
  {
    const recovering = computerStateSchema.enum.recovering;
    if (computer === recovering && this.previousComputer !== recovering)
      this.composerAfterRecovery = typing;
    this.previousComputer = computer;
  }

  /** Offer to restore typing once the computer is ready to receive another message. */
  takeRecovery(computer: ComputerState): boolean
  {
    if (!this.composerAfterRecovery || computer !== computerStateSchema.enum.ready)
      return false;
    this.composerAfterRecovery = false;
    return true;
  }
}
