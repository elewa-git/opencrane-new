import type { ComponentFixture } from '@angular/core/testing';

/** Check Angular's host once before a test reads the DOM of any component. */
export function fixtureElement<Component>(fixture: ComponentFixture<Component>): HTMLElement
{
  if (!(fixture.nativeElement instanceof HTMLElement))
    throw new Error('Expected a component root element');
  return fixture.nativeElement;
}

/** Apply pending changes before asserting what the person now sees. */
export function renderedFixture<Component>(fixture: ComponentFixture<Component>): HTMLElement
{
  fixture.detectChanges();
  return fixtureElement(fixture);
}
