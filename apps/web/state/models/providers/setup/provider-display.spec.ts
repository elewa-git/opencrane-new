import { expect, it } from 'vitest';
import { providerFacts, providerStatus } from './provider-display';
import type { ProviderRow } from '../requests/provider.types';

function connection(status: string): ProviderRow
{
  return {
    providerId: 'primary',
    provider: 'openai',
    name: 'Primary',
    revision: 2,
    position: 7,
    enabledModels: [],
    status,
  };
}

function readsProviderStatus(status: string, expected: string)
{
  expect(providerStatus(connection(status))).toBe(expected);
}

const fallback = 'Status not supplied';
it.each([
  ['ready', 'Model answered'],
  ['model_test_unknown', 'Model test outcome unknown'],
  ['future_status', fallback],
  ['constructor', fallback],
  ['__proto__', fallback],
  ['toString', fallback],
])('shows a local label for provider status %s', readsProviderStatus);

// Keep the incoming receipt and expected card states independent of the display code.
const passed = 'pass';
const skipped = 'skipped';
const unconfigured = 'not_configured';
const confirmed = 'confirmed';

const receipt = {
  changeId: 'verify',
  revision: 2,
  time: '2026-10-04T08:00:00Z',
  outcome: passed,
};

function showsMissingEvidence()
{
  const [key, reachability, answer] = providerFacts(connection('needs_key'));
  expect(key).toMatchObject({ kind: unconfigured, value: 'No key saved' });
  expect(reachability).toMatchObject({ kind: unconfigured, value: 'Not checked' });
  expect(answer).toMatchObject({ kind: unconfigured, value: 'Not tested' });
  expect(answer?.evidence).toBe('A model answer needs a separate priced test.');
}

function distinguishesSkippedTest()
{
  const provider = connection('connected_not_tested');
  provider.saved = receipt;
  provider.reachable = receipt;
  provider.modelAnswer = { ...receipt, outcome: skipped };
  const [key, reachability, answer] = providerFacts(provider);
  expect(key).toMatchObject({ kind: confirmed, value: 'Stored' });
  expect(reachability).toMatchObject({ kind: confirmed, value: 'The provider is reachable.' });
  expect(answer).toMatchObject({ kind: unconfigured, value: 'Connected, not tested' });
  expect(answer?.evidence).toContain('UTC');
}

function showsModelAnswer()
{
  const provider = connection('ready');
  provider.modelAnswer = { ...receipt, settledCents: 0 };
  const answer = providerFacts(provider)[2];
  expect(answer?.value).toBe('Model answered');
  expect(answer?.evidence).toContain('€0.00 settled');
  provider.modelAnswer = { ...receipt, model: 'example', settledCents: 125 };
  const named = providerFacts(provider)[2];
  expect(named?.value).toBe('example answered');
  expect(named?.evidence).toContain('€1.25 settled');
}

it('shows which setup checks have no evidence yet', showsMissingEvidence);
it('distinguishes reachability from a skipped model test', distinguishesSkippedTest);
it('shows the answer and settled amount even if the model name is absent', showsModelAnswer);

function preservesSettledCents()
{
  const provider = connection('ready');
  provider.modelAnswer = { ...receipt, settledCents: 9_007_199_254_740_990 };
  const answer = providerFacts(provider)[2];
  expect(answer?.evidence).toContain('€90071992547409.90 settled');
}

it('preserves the last cent of a large settlement', preservesSettledCents);
