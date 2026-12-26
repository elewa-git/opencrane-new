/** @file Pin wire examples for independent checks of provider settings and model choices. */

/** Distinguish provider updates that must not be confused during replay. */
export const ProviderEvent = {
  /** Start a new provider connection. */
  Created: 'provider.created',
  /** Select the revision of the stored credential. */
  KeySaved: 'provider.key_saved',
  /** Record the result of testing the connection. */
  Verified: 'provider.verification_recorded',
  /** Save the models the administrator permits. */
  ModelsSelected: 'provider.models_selected',
  /** Save the choice of model for an assistant or the organisation. */
  BindingSet: 'provider.model_binding_set',
  /** Pause or reopen new calls before enabling managed calls. */
  DrainChanged: 'provider.managed_calls_drain_set',
  /** Permanently switch the installation to managed calls. */
  Enabled: 'provider.managed_calls_enabled',
  /** Stop using a retired connection for new work. */
  Retired: 'provider.retired',
} as const;

/** Identify the connection tested by the settings requests. */
export const ProviderExample = {
  /** Select the original connection. */
  Primary: 'primary',
  /** Use a separate connection for competing commands. */
  Secondary: 'secondary',
  /** Set up the supported model service without sending a remote request. */
  Service: 'openai',
  /** Check network access to the service independently of a model answer. */
  Reachability: 'reachability',
  /** Save a successful check. */
  Pass: 'pass',
  /** Save a failed check. */
  Fail: 'fail',
  /** Show a connection that can currently receive work. */
  Ready: 'ready',
  /** Refuse a command when the connection cannot receive work. */
  NotReady: 'connection_not_ready',
  /** Refuse the administrator’s request without saving a change. */
  Refused: 'refused',
  /** Read the positions of all provider connections before a change. */
  All: 'provider-*',
} as const;

/** Pin the model choices that administrators can change or review. */
export const BindingExample = {
  /** Read and change model choices. */
  Bindings: 'bindings',
  /** Pick a model for one assistant. */
  Assistant: 'assistant',
  /** Use this choice for assistants without an explicit selection. */
  Default: 'silo_default',
  /** Choose the model that answers a message. */
  Chat: 'chat_turn',
  /** Save a model selection. */
  Select: 'select',
  /** Stop sending work to the selected model. */
  Pause: 'pause',
  /** Send work to another provider during retirement. */
  Replace: 'replace',
  /** Allow new calls to use the selected model. */
  Active: 'active',
  /** Preserve a pause through replay. */
  Paused: 'paused',
  /** Try a second model outside the saved selection. */
  Alternative: 'gpt-6-luna',
  /** Identify the first assistant in a competing change. */
  First: 'one',
  /** Identify the second assistant in a competing change. */
  Second: 'two',
  /** Count assistants across the installation. */
  Assistants: 'assistant-*',
  /** Keep the distinction between no routines and a missing reader. */
  Absent: 'absent',
  /** Explain that the reader could not finish a check. */
  Unavailable: 'unavailable',
} as const;
