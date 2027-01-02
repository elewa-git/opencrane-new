/** @file Keep the credential fields shared by installation, dispatch and replay in one place. */

import { z } from 'zod';

const text = z.string();

/** Keep the exact digest format used for both the hosted image and each call binding. */
export const credentialDigestSchema = text.regex(/^[a-f0-9]{64}$/u);

/** Keep a declaration readable when a hosted tool cannot specify one requirement. */
const unspecified = 'unknown';

/** Identify when a hosted tool expects to receive a credential. */
export const CredentialMode = {
  /** Ask for a new lease on every permitted call. */
  PerCall: 'per_call',
  /** Require proof of expiry and binding before reviewing the tool. */
  ShortLived: 'startup_short_lived',
  /** Record the requirement so the installer can refuse a lasting secret. */
  Lasting: 'startup_lasting',
  /** Retain an incomplete declaration for review. */
  Unspecified: unspecified,
} as const;

/** Describe the requested form of access without storing a token. */
export const CredentialMaterial = {
  /** Provide a temporary right to start this workload. */
  Capability: 'startup_capability',
  /** Use a time-limited OAuth access token. */
  OAuth: 'oauth_access',
  /** Refuse a request to hand the tool a reusable bearer secret. */
  RawBearer: 'raw_bearer',
  /** Bind one credential release to one tool call. */
  Lease: 'per_call_lease',
  /** The record does not establish the requested form of access. */
  Unspecified: unspecified,
} as const;

/** Identify how the tool expects to receive its credential. */
export const CredentialDelivery = {
  /** Keep delivery in memory between the provider and the tool process. */
  InMemory: 'memory_ipc',
  /** Refuse startup if the tool requires a secret in its environment. */
  Environment: 'environment',
  /** The record gives no verifiable delivery method. */
  Unspecified: unspecified,
} as const;

/** Identify how a tool replaces its credential when the current one expires. */
export const CredentialRenewal = {
  /** Ask a provider in memory for a replacement. */
  Provider: 'memory_provider',
  /** Restart under the same controls before using a replacement. */
  Restart: 'controlled_restart',
  /** The tool cannot renew its credential. */
  None: 'none',
  /** The record does not explain renewal. */
  Unspecified: unspecified,
} as const;

/** Keep the cause of a startup refusal visible when replaying tool registration. */
export const StartupRefusal = {
  /** The tool would retain a reusable secret. */
  LastingSecret: 'lasting_startup_secret_required',
  /** The declaration or the image binding could not be verified. */
  Unverified: 'startup_contract_unverified',
} as const;

/** Identify whose account and approval details must match the tool call. */
export const CredentialOwner = {
  /** Require the member's selected account and current access. */
  Personal: 'personal',
  /** Require company approval for this routine occurrence. */
  Company: 'company',
} as const;

/** Reserve credential release for an approved tool call. */
export const toolCallPurpose = 'tool_call';

/** Limit a single tool release to thirty seconds, even if the account lasts longer. */
export const maximumReleaseLifetimeMs = 30_000;
