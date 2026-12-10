import Fastify from 'fastify';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import { credentialPatterns, containsCredentialText }
  from '../../../libs/models/src/credential-patterns.ts';
import { addLocalOAuthProvider, localOAuthCredentials } from '../../../infra/dev-stack/test/oauth-demo.ts';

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
  function rememberProvider(closeProvider: () => Promise<void>) {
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

function generatesOpaqueCredentials() {
  const first = localOAuthCredentials();
  const second = localOAuthCredentials();
  expect(first.accounts[0].account).toBe('local-account');
  expect(first.accounts[0].permitted).toBe(true);
  expect(first.accounts[1].permitted).toBe(false);
  expect(first.accounts[0].key).not.toBe(first.accounts[1].key);
  expect(first.accounts[0].key).not.toBe(second.accounts[0].key);
  for (const account of first.accounts) {
    const patterns = credentialPatterns(account.key);
    expect(containsCredentialText(account.account, patterns)).toBe(false);
  }
}
it('generates separate credentials that do not share parts of the public account labels',
  generatesOpaqueCredentials);
