import type { z } from 'zod';

import type { providerRetiredSchema } from '@opencrane/events-models-providers';

export interface ProviderFact {
  changeId: string;
  time: string;
  revision: number;
  outcome: string;
  attemptId?: string | undefined;
  model?: string | undefined;
  reservationId?: string | undefined;
  reservedCents?: number | undefined;
  settledCents?: number | undefined;
}
export interface ProviderState {
  providerId: string;
  provider: 'openai' | 'anthropic';
  name: string;
  revision: number;
  position: number;
  secretRef?: string;
  saved?: ProviderFact;
  reachable?: ProviderFact | undefined;
  modelAnswer?: ProviderFact | undefined;
  lastReachable?: ProviderFact | undefined;
  lastModelAnswer?: ProviderFact | undefined;
  enabledModels: string[];
  modelsChanged?: ProviderFact;
  managedCallsEnabled?: true;
  managedCallsDraining?: boolean;
  retired?: ProviderFact & { choices: z.infer<typeof providerRetiredSchema>['choices'] };
}
