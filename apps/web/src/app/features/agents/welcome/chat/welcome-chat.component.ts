/** @file Display the welcome conversation and any setup needed before the first chat. */
import { afterRenderEffect, afterNextRender, ChangeDetectionStrategy, Component,
  ElementRef, viewChild, type OnDestroy }
  from '@angular/core';
import { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';
import { WelcomeVariant } from '@opencrane/protocol-agents-welcome/choices';
import { ChatSetupComponent } from '../../../../elements/chat/chat-setup.component';
import { BrandMarkComponent } from '../../../../elements/appearance/brand-mark.component';
import { DatePipe } from '@angular/common';
import { NavigationMenuComponent } from '../../../../elements/dialogs/menu/navigation-menu.component';
import { WelcomeChatStore } from '../../../../../../state/onboarding/chat/welcome-chat.store';
import {
  ArchiveState, ChatAccess, WelcomeState,
} from '../../../../../../state/onboarding/chat/welcome-chat.types';

/** Forward one answer at a time and release the visit when the page closes. */
@Component({
  selector: 'oc-welcome-chat',
  imports: [DatePipe, NavigationMenuComponent, ChatSetupComponent, BrandMarkComponent],
  templateUrl: './welcome-chat.component.html',
  styleUrl: './welcome-chat.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomeChatComponent implements OnDestroy
{
  protected readonly WelcomeStatus = WelcomeStatus;
  protected readonly ArchiveState = ArchiveState;
  protected readonly ChatAccess = ChatAccess;
  protected readonly WelcomeState = WelcomeState;
  protected readonly WelcomeVariant = WelcomeVariant;
  protected readonly noAssignmentRequested = 'not_requested';
  protected readonly assistantPrompt = 'What would make this week easier?';
  protected readonly acknowledgement = 'Continue to workspace';
  protected readonly store = new WelcomeChatStore();
  protected readonly navigationOpener = viewChild<ElementRef<HTMLButtonElement>>('menuOpener');
  protected readonly setupPage = viewChild<ElementRef<HTMLElement>>('setupPage');
  private readonly answer = viewChild<ElementRef<HTMLTextAreaElement>>('answer');

  /** Wait for the welcome view to render before reading a saved question and focusing its answer. */
  constructor()
  {
    afterNextRender(this.begin.bind(this));
    afterRenderEffect(this.focusComposer.bind(this));
  }

  /**
   * Place the cursor in a newly rendered answer field without scrolling the question out of view.
   */
  private focusComposer(): void
  {
    // Only focus a newly rendered question so Escape can return to the menu button.
    const answer = this.answer();
    answer?.nativeElement.focus({ preventScroll: true });
  }

  /** Stop pending checks and discard the answer when the person leaves. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Read the saved welcome after the first render. */
  private begin(): void
  {
    void this.store.begin();
  }

  /** Keep the typed answer ready for an explicit submission. */
  protected updateDraft(event: Event): void
  {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement)
      this.store.edit(target.value);
  }

  /** Keep the page open while the store checks and sends the answer. */
  protected submit(event: Event): void
  {
    event.preventDefault();
    this.store.submit();
  }

  /** Keep keyboard focus in welcome while a setup result is being replaced. */
  protected refreshSetup(): void
  {
    const setupPage = this.setupPage();
    setupPage?.nativeElement.focus({ preventScroll: true });
    this.store.refresh();
  }
}
