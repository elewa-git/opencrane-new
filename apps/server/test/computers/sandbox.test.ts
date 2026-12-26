/** @file Verify how Server reads the current Pod and delivers a credential to it. */
import assert from 'node:assert/strict';

import { it } from 'vitest';
import { z } from 'zod';

import { SandboxClient } from '@opencrane/isolation/workloads/kubernetes';

import { fakeKubectl } from '../../../../tests/fixtures/computer/fake-kubectl.ts';

const tokenFields = { id: z.string(), value: z.string(), expiresAt: z.number() };
const delivery = z.strictObject(tokenFields);
const testConfig = 'local-config';
const cluster = '--kubeconfig local-config --namespace computers';

async function checksBindings()
{
  const fixture = await fakeKubectl(`echo '{"items":[]}'`);
  try
  {
    const sandbox = new SandboxClient(testConfig, 'computers');
    assert.equal(await sandbox.state('assistant'), undefined);
    const bindings = 'get sandbox/assistant sandboxclaim/assistant pod/assistant';
    const command = `${cluster} ${bindings} --ignore-not-found -o json`;
    assert.deepEqual(await fixture.commands(), [command]);
  }
  finally
  {
    await fixture.close();
  }
}

it('checks the sandbox, claim and Pod in the configured namespace', checksBindings);

async function installsGrant()
{
  const fixture = await fakeKubectl();
  const token = { id: 'test', value: 'fixture-grant', expiresAt: Date.now() + 90_000 };
  try
  {
    const sandbox = new SandboxClient(testConfig, 'computers');
    await sandbox.credentials('assistant', token);
    await sandbox.credentials('assistant', token);
    const install = 'exec -i assistant -c computer -- /usr/bin/env -u NODE_OPTIONS';
    const runtime = '/usr/local/bin/node --disable-sigusr1 --experimental-strip-types';
    const command = `${cluster} ${install} ${runtime} /app/src/install-credential.ts`;
    assert.deepEqual(await fixture.commands(), [command]);
    assert.deepEqual(await fixture.input(delivery), token);
  }
  finally
  {
    await fixture.close();
  }
}

it('sends the grant once on stdin and keeps it out of command arguments', installsGrant);
