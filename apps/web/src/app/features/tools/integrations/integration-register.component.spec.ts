/** @file Keep keyboard focus on the selected integration filter while the list loads. */

import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, assert, it, vi } from 'vitest';
import { deferredReply } from '../../../../../test/support/deferred-reply';
import { renderedFixture } from '../../../../../test/support/fixture-element';
import { IntegrationRegisterComponent } from './integration-register.component';

function restoreNetwork(): void
{
  vi.unstubAllGlobals();
}

afterEach(restoreNetwork);

function selectedButton(fixture: ComponentFixture<IntegrationRegisterComponent>): HTMLButtonElement
{
  const host = renderedFixture(fixture);
  const selector = 'button[role="tab"][aria-selected="true"]';
  const button = host.querySelector(selector);
  if (!(button instanceof HTMLButtonElement))
    throw new Error('The register must have a selected tab.');
  return button;
}

function checkMove(
  fixture: ComponentFixture<IntegrationRegisterComponent>, key: string, expectedId: string,
): void
{
  const button = selectedButton(fixture);
  const event = new KeyboardEvent('keydown', { key, cancelable: true });
  button.dispatchEvent(event);
  const selected = selectedButton(fixture);
  assert.isTrue(event.defaultPrevented);
  assert.equal(selected.id, expectedId);
  assert.equal(document.activeElement, selected);
}

function navigateWhileLoading(): void
{
  const reply = deferredReply();
  const request = vi.fn<typeof fetch>();
  request.mockReturnValueOnce(reply.promise);
  vi.stubGlobal('fetch', request);
  const fixture = TestBed.createComponent(IntegrationRegisterComponent);
  const initial = selectedButton(fixture);
  assert.equal(initial.id, 'integrations-tab-all');
  initial.focus();
  checkMove(fixture, 'ArrowLeft', 'integrations-tab-review');
  checkMove(fixture, 'ArrowRight', 'integrations-tab-all');
  checkMove(fixture, 'ArrowRight', 'integrations-tab-attention');
  checkMove(fixture, 'End', 'integrations-tab-review');
  checkMove(fixture, 'Home', 'integrations-tab-all');
  fixture.destroy();
  const closed = new Response(null, { status: 204 });
  reply.release(closed);
}

it('keeps the selected filter and keyboard focus together', navigateWhileLoading);
