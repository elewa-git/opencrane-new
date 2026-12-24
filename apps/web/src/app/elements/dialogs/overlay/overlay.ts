/** @file Manage keyboard focus and dismissal for the browser’s nested dialogs. */

import {
  Directive, ElementRef, afterRenderEffect, inject, input, output, type OnDestroy,
} from '@angular/core';
import { DialogKey } from './dialog-key';

let nextOverlayId = 0;
const overlays = new WeakMap<HTMLDialogElement, Overlay>();

/** Find visible controls in this dialog so Tab skips hidden and nested controls. */
function focusableElements(dialog: HTMLDialogElement): HTMLElement[]
{
  const selector = [
    'button', 'a[href]', 'input', 'select', 'textarea', 'iframe', 'summary',
    '[contenteditable]:not([contenteditable=false])', 'audio[controls]', 'video[controls]', '[tabindex]',
  ].join(', ');
  const candidates = dialog.querySelectorAll<HTMLElement>(selector);
  const elements: HTMLElement[] = [];
  for (const element of Array.from(candidates)) {
    if (element.closest('dialog') !== dialog)
      continue;
    if (element.hasAttribute('tabindex') && element.tabIndex < 0)
      continue;
    if (element.matches(':disabled'))
      continue;
    if (element.getClientRects().length === 0)
      continue;
    elements.push(element);
  }
  return elements;
}

/** Return focus to the opener only if it is still visible and accepts focus. */
function focusOpener(opener: HTMLElement | undefined): boolean
{
  if (!opener?.isConnected || opener.getClientRects().length === 0)
    return false;
  opener.focus();
  return document.activeElement === opener;
}

/** Try the last open dialog when the original control has disappeared. */
function focusParentTitle(): boolean
{
  const candidates = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const panels = Array.from(candidates);
  const panel = panels.at(-1);
  const title = panel?.querySelector<HTMLElement>('header h2[tabindex="-1"]');
  if (!title)
    return false;
  title.focus();
  return document.activeElement === title;
}

/** Give keyboard users a place to continue if no dialog or opener remains. */
function focusPageHeading(): void
{
  const heading = document.querySelector<HTMLElement>('h1');
  if (!heading)
    return;
  heading.tabIndex = -1;
  heading.focus();
}

/** Keep keyboard navigation on the visible page after a panel closes. */
function restoreFocus(opener: HTMLElement | undefined): void
{
  // Return focus to the opener, or the parent dialog, or the page heading if needed.
  if (focusOpener(opener))
    return;
  if (focusParentTitle())
    return;
  focusPageHeading();
}

/** Close nested panels from the inside out so their connections can shut down. */
function dismissChildren(dialog: HTMLDialogElement): void
{
  const candidates = dialog.querySelectorAll<HTMLDialogElement>('dialog[open]');
  const children = Array.from(candidates);
  children.reverse();
  // Close child dialogs and connections before removing the parent.
  for (const child of children) {
    const overlay = overlays.get(child);
    if (overlay)
      overlay.dismiss();
    else
      child.close();
  }
}

/** Coordinate native dialog events with Angular inputs and outputs. */
@Directive({
  selector: 'dialog[ocOverlay]',
  exportAs: 'ocOverlay',
  host: {
    '(cancel)': 'cancel($event)',
    '(close)': 'finishClose()',
    '(keydown)': 'trapFocus($event)',
  },
})
export class Overlay implements OnDestroy
{
  /** Follow the visible state requested by the host after rendering. */
  readonly ocOverlay = input(false);
  /** Return keyboard focus here when the panel closes, if the control is still visible. */
  readonly returnFocusTo = input<HTMLElement>();
  /** Keep the dialog open when the host prevents dismissal. */
  readonly dismissDisabled = input(false);
  /** Notify the host once when the dialog closes. */
  readonly overlayClosed = output<void>();
  /** Link this dialog to its own heading. */
  readonly titleId = `oc-overlay-title-${++nextOverlayId}`;
  /** Link this dialog to its supporting text when present. */
  readonly descriptionId = `${this.titleId}-description`;
  private readonly element = inject<ElementRef<HTMLDialogElement>>(ElementRef);
  private opener: HTMLElement | undefined;
  private shown = false;

  /** Register this dialog for nested closes and follow its open state after rendering. */
  constructor()
  {
    overlays.set(this.element.nativeElement, this);
    afterRenderEffect(this.synchronise.bind(this));
  }

  /** Close the dialog and its children unless the caller has disabled dismissal. */
  dismiss(): void
  {
    if (this.dismissDisabled())
      return;
    dismissChildren(this.element.nativeElement);
    this.element.nativeElement.close();
    this.finishClose();
  }

  /** Treat Escape like the back action and prevent the native form action. */
  protected cancel(event: Event): void
  {
    // Handle Escape like Back, without submitting a form.
    event.preventDefault();
    if (this.dismissDisabled())
      return;
    this.dismiss();
  }

  /** Restore focus and notify the caller once, ignoring delayed closes after a reopen. */
  protected finishClose(): void
  {
    if (!this.shown || this.element.nativeElement.open)
      return;
    dismissChildren(this.element.nativeElement);
    this.shown = false;
    restoreFocus(this.opener);
    this.overlayClosed.emit();
  }

  /** Wrap Tab within this dialog while leaving a nested dialog to manage its own focus. */
  protected trapFocus(event: KeyboardEvent): void
  {
    if (event.key !== DialogKey.Tab)
      return;
    const dialog = this.element.nativeElement;
    const target = event.target;
    if (target instanceof Element && target.closest('dialog') !== dialog)
      return;
    const elements = focusableElements(dialog);
    const first = elements[0];
    const last = elements.at(-1);
    const active = document.activeElement;
    if (!first || !last) {
      event.preventDefault();
      this.focusTitle();
    } else if (event.shiftKey && (active === first || active?.id === this.titleId)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /** Remove the dialog from the registry and release its children and keyboard focus. */
  ngOnDestroy(): void
  {
    dismissChildren(this.element.nativeElement);
    overlays.delete(this.element.nativeElement);
    if (!this.shown)
      return;
    this.shown = false;
    this.element.nativeElement.close();
    restoreFocus(this.opener);
  }

  /** Follow the open input after rendering and remember where to return focus. */
  private synchronise(): void
  {
    const dialog = this.element.nativeElement;
    if (this.ocOverlay() && !dialog.open) {
      const active = document.activeElement;
      this.opener = this.returnFocusTo();
      if (!this.opener && active instanceof HTMLElement)
        this.opener = active;
      // A native dialog blocks background input, including input in nested overlays.
      dialog.showModal();
      this.shown = true;
      this.focusTitle();
    } else if (!this.ocOverlay() && dialog.open) {
      this.dismiss();
    }
  }

  /** Start at the heading when a panel opens or has no available controls. */
  private focusTitle(): void
  {
    const title = this.element.nativeElement.querySelector<HTMLElement>(`#${this.titleId}`);
    title?.focus();
  }
}
