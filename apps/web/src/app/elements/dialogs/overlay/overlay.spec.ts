import { Component, input, output } from '@angular/core';
import { LiveViewComponent } from '../../../features/computers/live-view/live-view.component';
import { TestBed } from '@angular/core/testing';
import { assert } from 'vitest';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { OverlayPanelComponent } from '../overlay-panel.component';

function showModal(this: HTMLDialogElement): void
{
  this.setAttribute('open', '');
}

function closeDialog(this: HTMLDialogElement): void
{
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
}

function installDialogMethods(dialog: HTMLDialogElement): void
{
  Object.defineProperty(dialog, 'showModal', { configurable: true, value: showModal });
  Object.defineProperty(dialog, 'close', { configurable: true, value: closeDialog });
}

function mockDialog(root: HTMLElement): HTMLDialogElement
{
  const dialog = root.querySelector('dialog');
  if (!dialog)
    throw new Error('Missing dialog');
  // jsdom has no modal dialogs. Chromium checks focus, blocked background input and Tab.
  installDialogMethods(dialog);
  return dialog;
}

function restoreMocks(): void
{
  vi.restoreAllMocks();
}

afterEach(restoreMocks);

const panel = { Drawer: 'drawer', Sheet: 'sheet' } as const;
const presentations = [panel.Drawer, panel.Sheet];
type Presentation = typeof presentations[number];

@Component({
  imports: [OverlayPanelComponent],
  template: `
    @if (presentation() === drawer) {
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
  readonly drawer = panel.Drawer;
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
  assert.strictEqual(body.classList.contains('oc-dogear'), presentation === panel.Sheet);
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
  assert.strictEqual(dialog.open, true);
  assert.strictEqual(document.activeElement?.textContent, 'Review');
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  assert.strictEqual(dialog.open, false);
  assert.lengthOf(closed.mock.calls, 1);
  fixture.componentRef.setInput('open', false);
  await fixture.whenStable();
  fixture.componentRef.setInput('open', true);
  await fixture.whenStable();
  // A queued close event from the old panel must not close the new panel.
  dialog.dispatchEvent(new Event('close'));
  assert.strictEqual(dialog.open, true);
  assert.lengthOf(closed.mock.calls, 1);
  fixture.componentRef.setInput('open', false);
  await fixture.whenStable();
  assert.strictEqual(dialog.open, false);
  assert.lengthOf(closed.mock.calls, 2);
}

it.each(presentations)(
  'closes the %s once and can reopen after a queued native close', checkCloseLifecycle,
);

async function checkDestruction(): Promise<void>
{
  const fixture = mountPanel(panel.Sheet);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const dialog = mockDialog(root);
  const closed = vi.fn();
  fixture.componentInstance.closed.subscribe(closed);
  fixture.componentRef.setInput('open', true);
  await fixture.whenStable();
  fixture.destroy();
  assert.strictEqual(dialog.open, false);
  assert.lengthOf(closed.mock.calls, 0);
}

it('closes an open native modal when its component is destroyed', checkDestruction);

@Component({
  imports: [OverlayPanelComponent, LiveViewComponent],
  template: `<oc-hinge-drawer [open]="open" title="Session">
    <oc-live-view conversationId="chat" />
  </oc-hinge-drawer>`,
})
class NestedViewerHost
{
  open = false;
}

async function checkNestedDismissal(): Promise<void>
{
  const request = vi.spyOn(globalThis, 'fetch');
  const refused = new Response('{}', { status: 403 });
  request.mockResolvedValue(refused);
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
    || !opener)
    throw new Error('Missing nested viewer');
  opener.click();
  await fixture.whenStable();
  assert.strictEqual(child.open, true);
  fixture.componentInstance.open = false;
  fixture.changeDetectorRef.markForCheck();
  await fixture.whenStable();
  assert.strictEqual(parent.open, false);
  assert.strictEqual(child.open, false);
  assert.strictEqual(opener.getAttribute('aria-expanded'), 'false');
  const viewerText = child.textContent;
  assert.isNotNull(viewerText);
  assert.include(viewerText, 'Disconnected');
  fixture.componentInstance.open = true;
  fixture.changeDetectorRef.markForCheck();
  await fixture.whenStable();
  assert.strictEqual(parent.open, true);
  assert.strictEqual(child.open, false);
}

it('dismisses a child viewer and resets its state before closing its parent', checkNestedDismissal);

async function checkHeaderLabels(presentation: Presentation): Promise<void>
{
  const fixture = mountPanel(presentation);
  fixture.componentRef.setInput('backLabel', 'Cancel');
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  assert.lengthOf(root.querySelectorAll('header button'), 1);
  const back = root.querySelector('header button');
  assert.isNotNull(back);
  const backText = back.textContent;
  assert.isNotNull(backText);
  assert.include(backText, 'Cancel');
  const icon = root.querySelector('header button span');
  assert.strictEqual(icon?.getAttribute('aria-hidden'), 'true');
  fixture.componentRef.setInput('backLabel', '');
  await fixture.whenStable();
  assert.lengthOf(root.querySelectorAll('header button'), 1);
  const close = root.querySelector('header button');
  assert.strictEqual(close?.getAttribute('aria-label'), 'Close Review');
}

it.each(presentations)('uses one labelled header action for the %s', checkHeaderLabels);
