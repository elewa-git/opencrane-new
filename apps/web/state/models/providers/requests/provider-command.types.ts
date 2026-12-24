/** @file Describe the reviewed changes a provider form can send and how to recognise a receipt. */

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

/** Select a free check, a priced test or a decision to skip testing. */
export type CheckAction = typeof CheckAction[keyof typeof CheckAction];

/** Supply the pricing fields only for a model test with explicit consent. */
export interface VerificationCommand extends ReviewedCommand
{
  /** Tell the server which check the admin chose. */
  action: CheckAction;
  /** Identify the model to call during a priced test. */
  model?: string;
  /** Identify the prices shown before the admin agreed to the test. */
  priceTableId?: string;
  /** Record explicit agreement to the cost of this test. */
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
  /** Reject a change if the reviewed connection has been edited. */
  expectedRevision: number;
  /** Match the provider history read before the admin chose this action. */
  expectedProviderSequence: number;
  /** Match the last recorded pause before changing how calls are admitted. */
  expectedDrainSequence: number;
  /** Request a pause before switching on member chat. */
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
    /** Create a connection before adding credentials. */
    action: typeof ProviderAction.Create;
    /** Select the service that hosts this connection’s models. */
    provider: ProviderRow['provider'];
    /** Name the connection in the organisation’s settings. */
    name: string;
  }
  | ProviderChange & {
    /** Update the models offered by an existing connection. */
    action: typeof ProviderAction.Models;
    /** List the ids that should remain enabled after the change. */
    models: string[];
  }
  | ReviewedCommand & {
    /** Send a new secret only with the request that saves it. */
    key: string;
  }
  | VerificationCommand
  | ChatSelection & {
    /** Identify the chat change when checking its outcome. */
    commandId: string;
  };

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
