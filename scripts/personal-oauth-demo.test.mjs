import Fastify from 'fastify';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import { addLocalOAuthProvider } from '../infra/dev-stack/test/oauth-demo.ts';

async function refusesUnsafeFixture() {
  const directory = await mkdtemp(`${tmpdir()}/oauth-demo-`);
  const demo = Fastify();
  async function close() {
    await demo.close();
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(close);
  const settings = { directory, redirectUri: 'https://app.example.test/api/my/tools/oauth/callback',
    accessToken: `local-account-${randomUUID()}` };
  function rememberProvider(closeProvider) {
    onTestFinished(closeProvider);
    return closeProvider;
  }
  const starting = addLocalOAuthProvider(demo, settings).then(rememberProvider);
  await expect(starting)
    .rejects.toThrow('Local OAuth test credential overlaps the public account label');
  expect(await readdir(directory)).toEqual([]);
}
it('refuses an unsafe local fixture before starting the provider or saving its settings',
  refusesUnsafeFixture);
