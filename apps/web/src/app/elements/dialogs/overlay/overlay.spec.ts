import { Component, input, output } from '@angular/core';
import { LiveViewComponent } from '../../../features/computers/live-view/live-view.component';
import { TestBed } from '@angular/core/testing';
import { assert } from 'vitest';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { HingeDrawerComponent } from '../hinge-drawer.component';
import { ModalSheetComponent } from '../modal-sheet.component';

function showModal(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
}

function closeDialog(this: HTMLDialogElement): void {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
}

function installDialogMethods(dialog: HTMLDialogElement): void {
  Object.defineProperty(dialog, 'showModal', { configurable: true, value: showModal });
  Object.defineProperty(dialog, 'close', { configurable: true, value: closeDialog });
}

function mockDialog(root: HTMLElement): HTMLDialogElement {
  const dialog = root.querySelector('dialog');
  if (!dialog) throw new Error('Missing dialog');
  // jsdom has no modal dialogs. Chromium checks focus, blocked background input and Tab.
  installDialogMethods(dialog);
  return dialog;
}

function restoreMocks(): void {
  vi.restoreAllMocks();
}

afterEach(restoreMocks);

const presentations = ['drawer', 'sheet'] as const;
type Presentation = typeof presentations[number];

@Component({
  imports: [HingeDrawerComponent, ModalSheetComponent],
  template: `
    @if (presentation() === 'drawer') {
      <oc-hinge-drawer title="Review" [open]="open()" [backLabel]="backLabel()"
        (closed)="closed.emit()">
        <p>Details</p><button overlayFooter>Continue</button>
      </oc-hinge-drawer>
    } @else {
      <oc-modal-sheet title="Review" [open]="open()" [backLabel]="backLabel()"
        (closed)="closed.emit()">
        <p>Details</p><button overlayFooter>Continue</button>
      </oc-modal-sheet>
    }
  `,
})
class PanelHost
{
  readonly presentation = input.required<Presentation>();
  readonly open = input(false);
  readonly backLabel = input('Back');
  readonly closed = output<void>();
}

function mountPanel(presentation: Presentation)
{
  const fixture = TestBed.createComponent(PanelHost);
  fixture.componentRef.setInput('presentation', presentation);
  return fixture;
}

async function checkPanelContent(presentation: Presentation): Promise<void>
{
  const fixture = mountPanel(presentation);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const body = root.querySelector('.body');
  const action = root.querySelector('footer button');
  assert.isNotNull(body);
  assert.strictEqual(body.textContent, 'Details');
  assert.strictEqual(action?.textContent, 'Continue');
  assert.strictEqual(body.classList.contains('oc-dogear'), presentation === 'sheet');
}

it.each(presentations)('keeps the body, footer and corner on the %s', checkPanelContent);

async function checkCloseLifecycle(presentation: Presentation): Promise<void>
{
  const fixture = mountPanel(presentation);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const dialog = mockDialog(root);
  const closed = vi.fn();
  fixture.componentInstance.closed.subscribe(closed);
  fixture.componentRef.setInput('open', true);
  await fixture.whenStable();
  expect(dialog.open).toBe(true);
  expect(document.activeElement?.textContent).toBe('Review');
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(dialog.open).toBe(false);
  expect(closed).toHaveBeenCalledTimes(1);
  fixture.componentRef.setInput('open', false);
  await fixture.whenStable();
  fixture.componentRef.setInput('open', true);
  await fixture.whenStable();
  // A queued close event from the old panel must not close the new panel.
  dialog.dispatchEvent(new Event('close'));
  expect(dialog.open).toBe(true);
  expect(closed).toHaveBeenCalledTimes(1);
  fixture.componentRef.setInput('open', false);
  await fixture.whenStable();
  expect(dialog.open).toBe(false);
  expect(closed).toHaveBeenCalledTimes(2);
}

it.each(presentations)(
  'closes the %s once and can reopen after a queued native close', checkCloseLifecycle,
);

async function checkDestruction(): Promise<void> {
  const fixture = mountPanel('sheet');
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const dialog = mockDialog(root);
  const closed = vi.fn();
  fixture.componentInstance.closed.subscribe(closed);
  fixture.componentRef.setInput('open', true);
  await fixture.whenStable();
  fixture.destroy();
  expect(dialog.open).toBe(false);
  expect(closed).not.toHaveBeenCalled();
}

it('closes an open native modal when its component is destroyed', checkDestruction);

@Component({
  imports: [HingeDrawerComponent, LiveViewComponent],
  template: `<oc-hinge-drawer [open]="open" title="Session">
    <oc-live-view conversationId="chat" />
  </oc-hinge-drawer>`,
})
class NestedViewerHost {
  open = false;
}

async function checkNestedDismissal(): Promise<void> {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 403 }));
  const fixture = TestBed.createComponent(NestedViewerHost);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  for (const dialog of root.querySelectorAll('dialog')) installDialogMethods(dialog);
  fixture.componentInstance.open = true;
  fixture.changeDetectorRef.markForCheck();
  await fixture.whenStable();
  const parent = root.querySelector('oc-hinge-drawer > dialog');
  const child = root.querySelector('oc-live-view dialog');
  const opener = root.querySelector<HTMLButtonElement>('oc-live-view .entry');
  if (!(parent instanceof HTMLDialogElement) || !(child instanceof HTMLDialogElement)
    || !opener) throw new Error('Missing nested viewer');
  opener.click();
  await fixture.whenStable();
  expect(child.open).toBe(true);
  fixture.componentInstance.open = false;
  fixture.changeDetectorRef.markForCheck();
  await fixture.whenStable();
  expect(parent.open).toBe(false);
  expect(child.open).toBe(false);
  expect(opener.getAttribute('aria-expanded')).toBe('false');
  expect(child.textContent).toContain('Disconnected');
  fixture.componentInstance.open = true;
  fixture.changeDetectorRef.markForCheck();
  await fixture.whenStable();
  expect(parent.open).toBe(true);
  expect(child.open).toBe(false);
}

it('dismisses a child viewer and resets its state before closing its parent', checkNestedDismissal);

async function checkHeaderLabels(presentation: Presentation): Promise<void>
{
  const fixture = mountPanel(presentation);
  fixture.componentRef.setInput('backLabel', 'Cancel');
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  expect(root.querySelectorAll('header button')).toHaveLength(1);
  expect(root.querySelector('header button')?.textContent).toContain('Cancel');
  expect(root.querySelector('header button span')?.getAttribute('aria-hidden')).toBe('true');
  fixture.componentRef.setInput('backLabel', '');
  await fixture.whenStable();
  expect(root.querySelectorAll('header button')).toHaveLength(1);
  expect(root.querySelector('header button')?.getAttribute('aria-label')).toBe('Close Review');
}

it.each(presentations)('uses one labelled header action for the %s', checkHeaderLabels);
