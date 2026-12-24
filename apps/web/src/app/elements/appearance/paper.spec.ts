import { assert } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { renderedFixture } from '../../../../test/support/fixture-element';
import { Crease } from './paper';

@Component({ imports: [Crease], template: '<hr [ocCrease]="complete()" />' })
class CreaseHost
{
  readonly complete = signal(true);
}

function animateNewCompletions()
{
  const fixture = TestBed.createComponent(CreaseHost);
  const element = renderedFixture(fixture);
  const crease = element.querySelector('hr');
  assert.isFalse(crease?.classList.contains('oc-crease-complete'));
  fixture.componentInstance.complete.set(false);
  fixture.detectChanges();
  fixture.componentInstance.complete.set(true);
  fixture.detectChanges();
  assert.isTrue(crease?.classList.contains('oc-crease-complete'));
  fixture.detectChanges();
  assert.strictEqual(element.querySelector('hr'), crease);
}

it('keeps restored completion static and animates only a new completion', animateNewCompletions);
