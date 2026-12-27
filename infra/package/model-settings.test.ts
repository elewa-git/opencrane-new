/** @file Check which model settings and secret references may reach each installed service. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkChatGptSecret, modelRuntimeSettings, checkModelSecrets, requirePackageProviderDestination } from './model-settings.ts';

/** Keep the package's public wire examples independent of the settings parser. */
const ModelMode = {
  Provider: 'provider',
  Stub: 'stub',
} as const;

function preparesRestrictedQualification()
{
  const models = { mode: ModelMode.Provider, qualification: true } as const;
  const settings = modelRuntimeSettings(models);
  assert.equal(settings['MODEL_UPSTREAM'], 'model-qualification:43003');
  assert.equal(settings['MODEL_KEY_FILE'], undefined);
  assert.equal(settings['MODEL_STUB_PORT'], undefined);
  const upstream = Buffer.from(settings['MODEL_UPSTREAM']);
  const data = { MODEL_UPSTREAM: upstream.toString('base64') };
  function checkDestination()
  {
    checkModelSecrets('runtime', { data }, models);
  }
  assert.doesNotThrow(checkDestination);
  const external = Buffer.from('api.openai.com:443');
  data.MODEL_UPSTREAM = external.toString('base64');
  assert.throws(checkDestination);
}
test('provider qualification prepares only the fixed separate stand-in without a fallback key',
  preparesRestrictedQualification);

function refusesEmbeddedStandInCredentials(): void
{
  const models = { mode: ModelMode.Provider, qualification: true } as const;
  const upstream = Buffer.from('model-qualification:43003');
  const data = { MODEL_UPSTREAM: upstream.toString('base64'), MODEL_KEY_FILE: 'embedded-key' };
  const stored = { data };
  function checkRuntime(): void
  {
    checkModelSecrets('runtime', stored, models);
  }
  assert.throws(checkRuntime, /Provider mode refuses stand-in settings/u);
}

test('provider qualification refuses an embedded stand-in key even with the allowed upstream',
  refusesEmbeddedStandInCredentials);

function keepsStubSecretRequirements(): void
{
  const models = { mode: ModelMode.Stub } as const;
  const stored = { data: {} };
  function checkRuntime(): void
  {
    checkModelSecrets('runtime', stored, models);
  }
  function checkFiles(): void
  {
    checkModelSecrets('runtimeFiles', stored, models);
  }
  assert.throws(checkRuntime, /Required secret field is absent: runtime.MODEL_UPSTREAM/u);
  assert.throws(checkFiles, /Required secret field is absent: runtimeFiles.model-stub-key/u);
}

test('the stand-in still requires its runtime settings and private key', keepsStubSecretRequirements);

function preparesMemoryDelivery()
{
  const settings = modelRuntimeSettings({ mode: ModelMode.Provider });
  assert.equal(settings['MEMORY_MCP_UPSTREAM'], '127.0.0.1:8080');
}

test('the installed models process can reach the built-in Memory server', preparesMemoryDelivery);

function refusesSharedSignIn()
{
  const configured = { CHATGPT_LINK_CONFIG_FILE: '/run/chatgpt-link/config.json' };
  const provider = { ...configured, PACKAGE_PROVIDER_MODE: '1' };
  const fleet = { ...provider, OPENCRANE_FLEET_TASK: 'test' };
  const qualification = { ...provider, PACKAGE_PROVIDER_QUALIFICATION: '1' };

  function checkSharedSecret()
  {
    checkModelSecrets('runtime', { data: configured }, { mode: ModelMode.Provider });
  }
  assert.throws(checkSharedSecret, /ChatGPT/u);
  for (const settings of [configured, fleet, qualification]) {
    function checkDestination()
    {
      requirePackageProviderDestination(settings);
    }
    assert.throws(checkDestination, /ChatGPT/u);
  }
  requirePackageProviderDestination(provider);
}
test('keeps hosted sign-in out of shared settings, stubs and test runs', refusesSharedSignIn);

async function checksPrivateMount()
{
  let reads = 0;
  function read(args: string[])
  {
    reads++;
    assert.deepEqual(args, ['-n', 'opencrane', 'get', 'secret', 'personal-login', '--ignore-not-found',
      '-o', 'go-template={{if index .data "config.json"}}ready{{end}}']);
    return Promise.resolve('ready');
  }
  await checkChatGptSecret('', 'opencrane', read);
  assert.equal(reads, 0);
  await checkChatGptSecret('personal-login', 'opencrane', read);
  assert.equal(reads, 1);
  function missingSecret()
  {
    return Promise.resolve('');
  }
  const missing = checkChatGptSecret('personal-login', 'opencrane', missingSecret);
  await assert.rejects(missing, /chatgpt.config.json/u);
}
test('verifies the optional private mount before Helm without returning any credentials',
  checksPrivateMount);

function rejectsSharedToolPort()
{
  const values = { mode: ModelMode.Provider } as const;
  const stored = { data: { TOOL_DISPATCH_PORT: 'NDMwMDY=' } };
  for (const name of ['runtime', 'runtimeFiles']) {
    function check()
    {
      checkModelSecrets(name, stored, values);
    }

    assert.throws(check, /Tool dispatch must stay out of shared runtime Secrets/u);
  }
}

test('a shared Secret cannot set the tool dispatch port', rejectsSharedToolPort);

function rejectsSharedBudgetDestination()
{
  const values = { mode: ModelMode.Provider } as const;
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

function rejectsSharedPreparationSettings()
{
  const values = { mode: ModelMode.Provider } as const;
  for (const key of ['GATEWAY_MAINTENANCE_PORT', 'GATEWAY_MAINTENANCE_URL'])
  {
    const stored = { data: { [key]: 'dW50cnVzdGVk' } };
    for (const name of ['runtime', 'runtimeFiles'])
    {
      function check()
      {
        checkModelSecrets(name, stored, values);
      }

      assert.throws(check, /Memory preparation must stay out of shared runtime Secrets/u);
    }
  }
}

test('shared secrets cannot set the private Memory preparation destination',
  rejectsSharedPreparationSettings);

/** Preserve the signed gateway and keep Server’s private command URL out of shared Secrets. */
function protectsCommandSettings()
{
  const models = { mode: ModelMode.Provider } as const;
  const shared = modelRuntimeSettings(models);
  assert.equal(shared['MODEL_DECISION_PORT'], '43001');
  for (const key of ['GATEWAY_COMMAND_PORT', 'GATEWAY_COMMAND_URL', 'MODEL_DECISION_URL']) {
    assert.equal(shared[key], undefined);
    const stored = { data: { [key]: 'dW50cnVzdGVk' } };
    for (const name of ['runtime', 'runtimeFiles']) {
      function check()
      {
        checkModelSecrets(name, stored, models);
      }
      assert.throws(check, /Gateway commands must stay out of shared runtime Secrets/u);
    }
  }
}

test('only the chart assigns private Gateway command settings', protectsCommandSettings);

function rejectsSharedKeySettings()
{
  const models = { mode: ModelMode.Provider } as const;
  const shared = modelRuntimeSettings(models);
  const prefixes = ['GATEWAY_KEY_CHECK_', 'PERSONAL_APPROVAL_'];
  const keys: string[] = [];
  for (const prefix of prefixes)
  {
    for (const setting of ['PORT', 'URL', 'CA_FILE', 'CERT_FILE', 'KEY_FILE'])
      keys.push(prefix + setting);
  }
  for (const key of keys)
  {
    assert.equal(shared[key], undefined);
    const stored = { data: { [key]: 'dW50cnVzdGVk' } };
    for (const name of ['runtime', 'runtimeFiles'])
    {
      function check()
      {
        checkModelSecrets(name, stored, models);
      }
      assert.throws(check, /key check settings must stay out of shared/u);
    }
  }
}

test('private key check settings cannot enter a shared Secret', rejectsSharedKeySettings);

/** Refuse both environment overrides and mounted copies of the private keyring. */
function rejectsSharedCustody()
{
  const fields = [
    'CONNECTION_CUSTODY_FILE', 'CONNECTION_CUSTODY_SOCKET', 'CONNECTION_CUSTODY_NAMESPACE',
    'CONNECTION_CUSTODY_KUBECONFIG', 'CUSTODY_PROXY_PORT', 'CONNECTION_KEYRING_FILE',
    'connection-custody.json', 'connection-custody-kubeconfig.json', 'private-key-ring.json',
  ];
  const models = { mode: ModelMode.Provider } as const;
  for (const field of fields)
  {
    const stored = { data: { [field]: '' } };
    for (const name of ['runtime', 'runtimeFiles'])
    {
      function check()
      {
        checkModelSecrets(name, stored, models);
      }
      assert.throws(check, /custody settings must stay out of shared/u, field);
    }
  }
}

await test('private connection custody cannot enter shared runtime Secrets', rejectsSharedCustody);
