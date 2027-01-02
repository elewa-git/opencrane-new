/** @file Name the choices shared by provider settings, saved checks and their readers. */
import { z } from 'zod';

/** Identify the service behind a model connection. */
export const ProviderService = {
  /** Use an OpenAI account. */
  OpenAI: 'openai',
  /** Use an Anthropic account. */
  Anthropic: 'anthropic',
} as const;

/** Identify whose chat turns use a saved model choice. */
export const ProviderBindingTarget = {
  /** Apply this choice to one assistant. */
  Assistant: 'assistant',
  /** Apply this choice when an assistant uses the silo default. */
  SiloDefault: 'silo_default',
} as const;

/** Indicate whether the saved model choice can serve new turns. */
export const ProviderBindingState = {
  /** Keep using the selected provider when access and spending checks allow it. */
  Active: 'active',
  /** Keep the model name while preventing new calls through this choice. */
  Paused: 'paused',
} as const;

/** Identify the check an administrator requested for a connection revision. */
export const ProviderCheckKind = {
  /** Check whether the account can reach the provider. */
  Reachability: 'reachability',
  /** Ask a particular model for a test response. */
  Model: 'model',
} as const;

/** Describe the evidence returned for one provider check. */
export const ProviderCheckOutcome = {
  /** The requested check succeeded. */
  Pass: 'pass',
  /** The provider check failed. */
  Fail: 'fail',
  /** The saved evidence cannot establish whether the check succeeded. */
  Unknown: 'unknown',
  /** An administrator skipped this check. */
  Skipped: 'skipped',
  /** The budget writer refused spending for this check. */
  BudgetRefused: 'budget_refused',
} as const;

/** Match a saved provider change when registering events or choosing a background task. */
export const ProviderEventType = {
  /** An administrator named the connection. */
  Created: 'provider.created',
  /** A new key reference invalidated earlier verification. */
  KeySaved: 'provider.key_saved',
  /** An administrator selected models available for later grants. */
  ModelsSelected: 'provider.models_selected',
  /** An assistant or the silo received a model choice or pause. */
  ModelBindingSet: 'provider.model_binding_set',
  /** An administrator started or cancelled a pause on new calls. */
  ManagedCallsDrainSet: 'provider.managed_calls_drain_set',
  /** The budget stream recorded the switch to managed calls. */
  ManagedCallsEnabled: 'provider.managed_calls_enabled',
  /** An administrator retired the provider and reviewed its remaining choices. */
  Retired: 'provider.retired',
  /** An administrator asked for a check of this revision. */
  VerificationRequested: 'provider.verification_requested',
  /** One attempt consumed its permission to send the check. */
  VerificationDispatched: 'provider.verification_dispatched',
  /** The result records the attempt and any charge. */
  VerificationRecorded: 'provider.verification_recorded',
} as const;

/** Preserve the lower-case provider names exposed by the settings API. */
export const providerServiceSchema = z.enum(Object.values(ProviderService));

/** Validate a saved target or the target shown in an assistant's usage report. */
export const providerBindingTargetSchema = z.enum(Object.values(ProviderBindingTarget));

/** Validate an active or paused choice using its saved spelling. */
export const providerBindingStateSchema = z.enum(Object.values(ProviderBindingState));
