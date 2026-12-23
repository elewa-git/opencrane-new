import type { ProviderRow } from './provider.types';

/** Keep the same command reference and revision when checking a missing result. */
interface ReviewedCommand
{
  commandId: string;
  expectedRevision: number;
}

/** Name a new connection or save the selected model ids for an existing one. */
export const ProviderAction = {
  /** Create the connection without including a key. */
  Create: 'create',
  /** Replace the enabled models at the reviewed revision. */
  Models: 'models',
  /** Select the default for member chats. */
  SelectChatDefault: 'select_chat_default',
  /** Pause new turns before enabling managed chat calls. */
  StartDrain: 'start',
} as const;

/** Keep a free verification separate from a priced request. */
export const CheckAction = {
  /** Check whether the provider can be reached without a model call. */
  Reachability: 'reachability',
  /** Use the specific model and price accepted by the administrator. */
  Test: 'test',
  /** Record a decision to continue without testing the model. */
  Skip: 'skip',
} as const;

export type CheckAction = typeof CheckAction[keyof typeof CheckAction];

/** Supply the pricing fields only for a model test with explicit consent. */
export interface VerificationCommand extends ReviewedCommand
{
  action: CheckAction;
  model?: string;
  priceTableId?: string;
  consent?: true;
}

/** Check the previous default at the positions returned by the same provider read. */
interface SelectDefault
{
  action: typeof ProviderAction.SelectChatDefault;
  model: string;
  expectedRevision: number;
  expectedProviderSequence: number;
  expectedBindingSequence: number;
  expectedSourceRevision: number | undefined;
}

/** Start a pause or switch on chat using the latest pause and provider positions. */
export interface ChatPositions
{
  expectedRevision: number;
  expectedProviderSequence: number;
  expectedDrainSequence: number;
  action?: typeof ProviderAction.StartDrain;
}

/** Add the command reference only when the chat setup action is sent. */
export type ChatSelection = SelectDefault | ChatPositions;

/** Identify the provider in the body only for creation or model selection. */
interface ProviderChange extends ReviewedCommand
{
  providerId: string;
}

/** Preserve the exact fields sent by each provider form. */
export type ProviderCommand =
  | ProviderChange & {
    action: typeof ProviderAction.Create;
    provider: ProviderRow['provider'];
    name: string;
  }
  | ProviderChange & { action: typeof ProviderAction.Models; models: string[] }
  | ReviewedCommand & { key: string }
  | VerificationCommand
  | ChatSelection & { commandId: string };

/** Confirm the recorded operation before advancing setup. */
export const ProviderOperation = {
  /** A new connection has been saved. */
  Created: 'provider.created',
  /** A first key or a replacement has been stored. */
  KeySaved: 'provider.key_saved',
  /** A choice of enabled models has been recorded. */
  ModelsSelected: 'provider.models_selected',
  /** The chat default was recorded before calls were enabled. */
  BindingSaved: 'provider.model_binding_set',
} as const;
