import { expect, it } from 'vitest';
import {
  hostedChangeReplySchema, hostedRegistrationReplySchema, mcpDiscoveryStatusSchema,
  registrySearchReplySchema, remoteRegistrationReplySchema,
} from '../src/tool-installation.ts';

function checkRegistryRows() {
  const app = {
    name: 'team/clock', version: '1', description: '', locator: 'https://clock.example.org',
  };
  const reply = { rows: [app] };
  expect(registrySearchReplySchema.parse(reply)).toEqual(reply);
  const unsafe = { ...app, locator: 'http://clock.example.org' };
  expect(registrySearchReplySchema.safeParse({ rows: [unsafe] }).success).toBe(false);
  const rows = Array.from<typeof app>({ length: 20 }).fill(app);
  expect(registrySearchReplySchema.safeParse({ rows }).success).toBe(true);
  rows.push(app);
  expect(registrySearchReplySchema.safeParse({ rows }).success).toBe(false);
}

function checkDiscovery() {
  const tool = { name: 'clock', revision: 'r1' };
  const inventory = { schemaDigest: 'digest', tools: [tool] };
  const status = { serverId: 'clock', changeRef: 'change', state: 'needs_input', inventory };
  const reply = mcpDiscoveryStatusSchema.parse(status);
  expect(reply.inventory?.serverInfo).toEqual({ name: 'Server', version: 'Version not provided' });
  expect(reply.inventory?.tools[0]).toEqual({
    ...tool, definition: 'Definition not stored; rediscovery required.',
    readOnly: false, destructive: false,
  });
  expect(mcpDiscoveryStatusSchema.safeParse({ ...status, state: 'ready' }).success).toBe(false);
}

function checkRegistration() {
  const change = { changeRef: 'change' };
  expect(remoteRegistrationReplySchema.parse(change)).toEqual(change);
  expect(hostedRegistrationReplySchema.safeParse(change).success).toBe(false);
  const saved = { ...change, serverId: 'clock' };
  expect(hostedRegistrationReplySchema.parse(saved)).toEqual(saved);
  expect(hostedChangeReplySchema.safeParse({ status: 'unknown' }).success).toBe(true);
  expect(hostedChangeReplySchema.safeParse({ status: 'applied' }).success).toBe(true);
  expect(hostedChangeReplySchema.safeParse({ status: 'pending' }).success).toBe(false);
}

it('limits registry results to twenty HTTPS addresses', checkRegistryRows);
it('keeps absent discovery evidence distinct from a known definition', checkDiscovery);
it('checks separate remote, hosted and change replies', checkRegistration);
