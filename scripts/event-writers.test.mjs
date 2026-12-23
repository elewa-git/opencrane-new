import { expect, test } from 'vitest';
import { eventWriters } from './event-writers.mjs';

const upload = `
  async function uploadFile(options) {
    const scanned = await saveFile(options);
    const { type, details } = scanned;
    const command = { eventId, type, value: details };
    await fileCommand(store, command);
  }`;

function eventNames(selector) {
  const writers = eventWriters('upload.ts', selector + upload);
  function name(writer) {
    expect(writer.operation).toBe('uploadFile');
    return writer.type;
  }
  return writers.map(name);
}

function checkBothChoices() {
  const selector = `
    async function saveFile(options) {
      if (options.infected) return { type: 'file.rejected' as const, details };
      return { type: 'file.uploaded' as const, details };
    }`;
  expect(eventNames(selector)).toEqual(['file.rejected', 'file.uploaded']);
}

test('checks both event choices returned by a local upload helper', checkBothChoices);

function checkForeignChoice() {
  const selector = `
    function saveFile(options) {
      if (options.changed) return { type: 'grant.given', details };
      return { type: 'file.uploaded', details };
    }`;
  expect(eventNames(selector)).toContain('grant.given');
}

test('reports a choice owned by another domain even on a conditional path', checkForeignChoice);

function checkOpaqueChoices() {
  const selectors = [
    '',
    'function saveFile() { return opaque(); }',
    "function saveFile() { return { type: 'file.uploaded', ...extra }; }",
    "function saveFile() { return { type: 'file.uploaded', [key]: other }; }",
    "function saveFile() { if (skip) return remote(); return { type: 'file.uploaded' }; }",
  ];
  for (const selector of selectors) {
    expect(eventNames(selector)).toEqual(['unresolved type']);
  }
}

test('keeps unknown and overwritten event fields visible', checkOpaqueChoices);

function checkShadowedHelper() {
  const selector = "function saveFile() { return { type: 'file.uploaded' }; }";
  const shadowed = upload.replace('uploadFile(options)', 'uploadFile(options, saveFile)');
  const writers = eventWriters('upload.ts', selector + shadowed);
  expect(writers[0].type).toBe('unresolved type');
}

test('ignores another function with the same name as a supplied helper', checkShadowedHelper);
