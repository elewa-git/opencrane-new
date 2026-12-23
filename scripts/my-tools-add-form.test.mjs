import { expect, it } from 'vitest';
import { newToolAddress } from './my-tools-add-form.mjs';

function addForm(hasSavedRegistration = false) {
  const actions = [];
  let editable = !hasSavedRegistration;
  let discoveryRestored = false;
  const address = { isEnabled };
  const another = { isVisible: anotherVisible, click: startAnother };
  const status = { click: restoreDiscovery };
  const page = { getByLabel, getByRole };
  return { page, address, actions };

  async function isEnabled() {
    return editable;
  }

  async function anotherVisible() {
    return discoveryRestored;
  }

  async function startAnother() {
    expect(discoveryRestored).toBe(true);
    actions.push('Add another server');
    editable = true;
  }

  async function restoreDiscovery() {
    actions.push('Check status');
    discoveryRestored = true;
  }

  function getByLabel(name) {
    expect(name).toBe('Server URL');
    return address;
  }

  function getByRole(role, options) {
    expect(role).toBe('button');
    if (options.name === 'Add another server') {
      return another;
    }
    expect(options.name).toBe('Check status');
    return status;
  }
}

async function freshForm() {
  const form = addForm();
  expect(await newToolAddress(form.page)).toBe(form.address);
  expect(await form.address.isEnabled()).toBe(true);
  expect(form.actions).toEqual([]);
}

async function recoveredForm() {
  const form = addForm(true);
  expect(await newToolAddress(form.page)).toBe(form.address);
  expect(await form.address.isEnabled()).toBe(true);
  expect(form.actions).toEqual(['Check status', 'Add another server']);
}

it('uses an editable new form without a status request', freshForm);
it('starts another server after restoring the earlier discovery', recoveredForm);

async function alreadyRecoveredForm() {
  const form = addForm(true);
  const check = form.page.getByRole('button', { name: 'Check status' });
  await check.click();
  expect(await newToolAddress(form.page)).toBe(form.address);
  expect(await form.address.isEnabled()).toBe(true);
  expect(form.actions).toEqual(['Check status', 'Add another server']);
}

it('uses Add another server when discovery was already restored', alreadyRecoveredForm);
