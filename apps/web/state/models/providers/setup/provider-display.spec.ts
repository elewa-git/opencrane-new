import { expect, it } from 'vitest';
import { providerStatus } from './provider-display';
import type { ProviderRow } from '../requests/provider.types';

function readsProviderStatus(status: string, expected: string)
{
  const provider: ProviderRow = {
    providerId: 'primary',
    provider: 'openai',
    name: 'Primary',
    revision: 2,
    position: 7,
    enabledModels: [],
    status,
  };
  expect(providerStatus(provider)).toBe(expected);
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
