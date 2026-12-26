/** @file Describe the reviewed changes a provider form can send and how to recognise a receipt. */

import type { ReviewedCommand, VerificationCommand } from '@opencrane/protocol-models-verification/command.types';
import type { ProviderRow } from './provider.types';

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
