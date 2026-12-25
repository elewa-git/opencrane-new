/**
 * @file Share keyboard focus and setup actions between Models and the Spending connection panel.
 */

import { Directive, type OnInit, type OnDestroy } from '@angular/core';
import {
  DialogFocusStore, scheduleControlFocus,
} from '../../../../../../state/dialogs/dialog-focus.store';
import type { ProviderChecksStore } from '../../../../../../state/models/providers/provider-checks.store';
import { CheckOutcome, LoadState, type ProviderView } from '../../../../../../state/models/providers/setup/provider-setup.types';

/** Accept draft text only from a form input. */
export function inputValue(event: Event): string
{
  const target = event.target;
  if (target instanceof HTMLInputElement)
  {
    return target.value;
  }
  return '';
}

/** Announce the new setup step to keyboard users through its heading. */
function focusProviderStepHeading(): void
{
  const heading = document.getElementById('provider-step-title');
  heading?.focus();
}

/** Wait for Angular to render the next setup step before returning focus. */
function focusStep(): void
{
  scheduleControlFocus(focusProviderStepHeading);
}

/** Return to the chat controls for the provider the admin just connected. */
function focusChat(id: string): void
{
  const setup = document.getElementById('chat-setup-' + id);
  setup?.focus();
}

/** Follow the current overview link after a connection has been created. */
function requestedId(): string | null
{
  return new URLSearchParams(globalThis.location.search).get('provider');
}

/** Keep a newly added connection visible when the address names a different provider. */
function showProvider(providerId: string): void
{
  const address = new URL(location.href);
  if (address.searchParams.has('provider'))
  {
    address.searchParams.set('provider', providerId);
    history.replaceState(history.state, '', address);
  }
}

/** Give Models and Spending the same consent control and keyboard focus behaviour. */
@Directive()
export abstract class ProviderControls implements OnInit, OnDestroy
{
  protected readonly loadStates = LoadState;
  protected readonly checkOutcomes = CheckOutcome;
  protected abstract readonly store: ProviderChecksStore;
  /** Keep the invoking button available while this setup dialog is open. */
  protected readonly setupFocus = new DialogFocusStore();
  protected readonly view: ProviderView = {
    clearOpener: this.clearOpener.bind(this), requestedId, showProvider, focusStep, focusChat,
  };

  /** Start a fresh read with this screen’s store. */
  ngOnInit(): void
  {
    void this.store.load();
  }

  /** Cancel any outstanding checks before Angular removes this screen. */
  ngOnDestroy(): void
  {
    this.store.close();
    this.setupFocus.release();
  }

  /** Save the actual button only when the store accepts the opening action. */
  protected rememberOpener(button: HTMLElement): void
  {
    this.setupFocus.remember(button);
  }

  /** Release the reference after the dialog has returned focus. */
  private clearOpener(): void
  {
    this.setupFocus.closed();
  }

  /** Leave the field empty if the event did not originate from an input. */
  protected keyChanged(event: Event): void
  {
    this.store.keyChanged(inputValue(event));
  }

  /** Treat a missing checkbox just like a refusal to charge. */
  protected modelConsentChanged(event: Event): void
  {
    const target = event.target;
    const checked = target instanceof HTMLInputElement && target.checked;
    this.store.modelConsentChanged(checked);
  }
}
