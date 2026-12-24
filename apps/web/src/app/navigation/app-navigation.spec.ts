import { TestBed } from '@angular/core/testing';
import { afterEach, assert, it } from 'vitest';
import { renderedFixture } from '../../../test/support/fixture-element';
import { AppComponent } from '../app.component';

/** Leave the next screen at the root address. */
function restoreAddress(): void
{
  history.replaceState(null, '', '/');
}

afterEach(restoreAddress);

/** Follow the same visited addresses in both directions. */
function changesPageOnBrowserNavigation(): void
{
  history.replaceState(null, '', '/account/preferences');
  const fixture = TestBed.createComponent(AppComponent);
  const root = renderedFixture(fixture);
  assert.include(root.textContent, 'Personal preferences are not available yet.');
  history.pushState(null, '', '/account/assistant');
  window.dispatchEvent(new PopStateEvent('popstate'));
  fixture.detectChanges();
  assert.include(root.textContent, 'Review your saved persona');
  assert.notInclude(root.textContent, 'Personal preferences are not available yet.');
  history.replaceState(null, '', '/account/preferences');
  window.dispatchEvent(new PopStateEvent('popstate'));
  fixture.detectChanges();
  assert.include(root.textContent, 'Personal preferences are not available yet.');
}
it('draws the requested app page after internal navigation and browser history changes',
  changesPageOnBrowserNavigation);
