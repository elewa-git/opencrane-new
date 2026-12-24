import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PersonalSettingsShellComponent } from '../../src/app/features/account/personal-settings-shell.component';
import { OrganisationShellComponent } from
  '../../src/app/features/organisation/shell/organisation-shell.component';
import { dialogFixture } from '../../test/support/dialog-fixture';
import { fixtureElement } from '../../test/support/fixture-element';
import { PhoneMenuStore } from './phone-menu.store';

const dialog = dialogFixture();

function cleanUp()
{
  TestBed.resetTestingModule();
  dialog.restore();
  vi.unstubAllGlobals();
}

beforeEach(dialog.install);
afterEach(cleanUp);

function resize(width: number)
{
  vi.stubGlobal('innerWidth', width);
  window.dispatchEvent(new Event('resize'));
}

function checkWidth(frame: Type<PersonalSettingsShellComponent | OrganisationShellComponent>)
{
  vi.stubGlobal('innerWidth', 390);
  const fixture = TestBed.createComponent(frame);
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  const button = root.querySelector<HTMLButtonElement>('.mobile-bar button');
  if (!button)
    throw new Error('Missing settings menu button');
  button.click();
  fixture.detectChanges();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  resize(700);
  fixture.detectChanges();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  resize(701);
  fixture.detectChanges();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  resize(390);
  fixture.detectChanges();
  expect(button.getAttribute('aria-expanded')).toBe('false');
}

function personalMenu()
{
  checkWidth(PersonalSettingsShellComponent);
}

function organisationMenu()
{
  checkWidth(OrganisationShellComponent);
}

function separateVisits()
{
  const first = new PhoneMenuStore();
  const second = new PhoneMenuStore();
  first.show();
  expect(second.open()).toBe(false);
  second.show();
  first.close();
  expect(second.open()).toBe(true);
}

it('keeps the personal menu open at 700 pixels and closes it above that', personalMenu);
it('keeps the organisation menu open at 700 pixels and closes it above that', organisationMenu);
it('keeps one visit’s menu independent of another', separateVisits);
