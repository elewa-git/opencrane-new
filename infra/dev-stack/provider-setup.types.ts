import type { ProviderBindingKind } from '@opencrane/protocol-models-chat-default/setup';

/** Keep the development session and credentials in the setup process. */
export interface SetupOptions
{
  server: string;
  origin: string;
  cookie: string;
  silo: string;
  value: string;
  real?: boolean;
}

/** Use the provider revision from the last confirmed write. */
interface Revision
{
  expectedRevision: number;
}

/** The same read must supply both positions when managed calls change. */
interface DrainPositions extends Revision
{
  expectedProviderSequence: number;
  expectedDrainSequence: number;
}

/** Accept only the fields required by each step of the development setup. */
export interface ProviderSetupInputs
{
  create: {
    action: 'create';
    providerId: string;
    provider: 'openai';
    expectedRevision: 0;
    name: string;
  };
  save: Revision & { key: string };
  reachability: Revision & { action: 'reachability' };
  test: Revision & {
    action: 'test';
    model: string;
    priceTableId: string;
    consent: true;
  };
  models: Revision & { action: 'models'; providerId: string; models: string[] };
  default: Revision & {
    action: 'select';
    kind: typeof ProviderBindingKind.silo_default;
    dependantId: string;
    task: 'chat_turn';
    model: string;
    expectedProviderSequence: number;
    expectedBindingSequence: number;
  };
  drain: DrainPositions & { action: 'start' };
  'switch-on': DrainPositions;
}

/** A retry must keep the command id that the first request used. */
export type SetupCommand = ProviderSetupInputs[keyof ProviderSetupInputs] & { commandId: string };
