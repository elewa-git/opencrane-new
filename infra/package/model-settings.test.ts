import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkChatGptSecret, modelRuntimeSettings, checkModelSecrets, requirePackageProviderDestination } from './model-settings.ts';

function preparesRestrictedQualification() {
  const models = { mode: 'provider' as const, qualification: true };
  const settings = modelRuntimeSettings(models);
  assert.equal(settings['MODEL_UPSTREAM'], 'model-qualification:43003');
  assert.equal(settings['MODEL_KEY_FILE'], undefined);
  assert.equal(settings['MODEL_STUB_PORT'], undefined);
  const data = { MODEL_UPSTREAM: Buffer.from(settings['MODEL_UPSTREAM']!).toString('base64') };
  assert.doesNotThrow(() => checkModelSecrets('runtime', { data }, models));
  data.MODEL_UPSTREAM = Buffer.from('api.openai.com:443').toString('base64');
  assert.throws(() => checkModelSecrets('runtime', { data }, models));
}
test('provider qualification prepares only the fixed separate stand-in without a fallback key',
  preparesRestrictedQualification);

function refusesEmbeddedStandInCredentials(): void {
  const models = { mode: 'provider' as const, qualification: true };
  const upstream = Buffer.from('model-qualification:43003');
  const data = { MODEL_UPSTREAM: upstream.toString('base64'), MODEL_KEY_FILE: 'embedded-key' };
  const stored = { data };
  function checkRuntime(): void {
    checkModelSecrets('runtime', stored, models);
  }
  assert.throws(checkRuntime, /Provider mode refuses stand-in settings/u);
}

test('provider qualification refuses an embedded stand-in key even with the allowed upstream',
  refusesEmbeddedStandInCredentials);

function keepsStubSecretRequirements(): void {
  const models = { mode: 'stub' as const };
  const stored = { data: {} };
  function checkRuntime(): void {
    checkModelSecrets('runtime', stored, models);
  }
  function checkFiles(): void {
    checkModelSecrets('runtimeFiles', stored, models);
  }
  assert.throws(checkRuntime, /Required secret field is absent: runtime.MODEL_UPSTREAM/u);
  assert.throws(checkFiles, /Required secret field is absent: runtimeFiles.model-stub-key/u);
}

test('the stand-in still requires its runtime settings and private key', keepsStubSecretRequirements);

function preparesMemoryDelivery() {
  const settings = modelRuntimeSettings({ mode: 'provider' });
  assert.equal(settings['MEMORY_MCP_UPSTREAM'], '127.0.0.1:8080');
}

test('the installed models process can reach the built-in Memory server', preparesMemoryDelivery);

test('keeps hosted sign-in out of shared settings, stubs and test runs', () => {
  const configured = { CHATGPT_LINK_CONFIG_FILE: '/run/chatgpt-link/config.json' };
  const provider = { ...configured, PACKAGE_PROVIDER_MODE: '1' };
  assert.throws(() => checkModelSecrets('runtime', { data: configured }, { mode: 'provider' }), /ChatGPT/u);
  assert.throws(() => requirePackageProviderDestination(configured), /ChatGPT/u);
  assert.throws(() => requirePackageProviderDestination({ ...provider, OPENCRANE_FLEET_TASK: 'test' }), /ChatGPT/u);
  assert.throws(() => requirePackageProviderDestination({ ...provider, PACKAGE_PROVIDER_QUALIFICATION: '1' }), /ChatGPT/u);
  assert.doesNotThrow(() => requirePackageProviderDestination(provider));
});

test('verifies the optional private mount before Helm without returning any credentials', async () => {
  let reads = 0;
  function read(args: string[]) {
    reads++;
    assert.deepEqual(args, ['-n', 'opencrane', 'get', 'secret', 'personal-login', '--ignore-not-found',
      '-o', 'go-template={{if index .data "config.json"}}ready{{end}}']);
    return Promise.resolve('ready');
  }
  await checkChatGptSecret('', 'opencrane', read);
  assert.equal(reads, 0);
  await checkChatGptSecret('personal-login', 'opencrane', read);
  assert.equal(reads, 1);
  await assert.rejects(checkChatGptSecret('personal-login', 'opencrane', () => Promise.resolve('')),
    /chatgpt.config.json/u);
});

function rejectsSharedBudgetDestination()
{
  const values = { mode: 'provider' } as const;
  for (const key of ['BUDGET_SETTLEMENT_PORT', 'BUDGET_SETTLEMENT_URL']) {
    const stored = { data: { [key]: 'dW50cnVzdGVk' } };
    for (const name of ['runtime', 'runtimeFiles']) {
      function check()
      {
        checkModelSecrets(name, stored, values);
      }

      assert.throws(check, /Budget settlement must stay out of shared runtime Secrets/u);
    }
  }
}

test('Budget settlement cannot be supplied to every service through a shared Secret',
  rejectsSharedBudgetDestination);
