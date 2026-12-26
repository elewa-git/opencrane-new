/** @file Check OAuth configuration changes, consent attempts and the workers claiming them. */
import { z } from 'zod';

import { recordIdSchema as connectionId } from '@opencrane/events-fields/ids';

import { digestSchema, revisionSchema, scopesSchema, timestampSchema } from './identifiers.ts';
import { secretRefSchema } from './secret-reference.ts';

/** Name the changes that precede a verified account or a renewed token. */
export const OAuthEventType = {
  /** Record a change to the tool server's sign-in settings. */
  ConfigurationRecorded: 'mcp.oauth_configuration_recorded',
  /** Start a consent attempt without activating an account. */
  Started: 'connection.oauth_started',
  /** Name the worker responsible for the next exchange. */
  ExchangeClaimed: 'connection.oauth_exchange_claimed',
  /** Begin renewing the current credential generation. */
  RefreshStarted: 'connection.refresh_started',
} as const;

/** Tell workers whether they can rely on a saved settings digest. */
export const OAuthConfigurationStatus = {
  /** A settings change has started and its digest is unavailable. */
  Changing: 'changing',
  /** The service has saved the settings and recorded their digest. */
  Ready: 'ready',
} as const;

/** Distinguish the two exchanges a worker can claim. */
export const OAuthExchangePurpose = {
  /** Exchange the member's authorisation code after consent. */
  Consent: 'consent',
  /** Renew access using an existing refresh token. */
  Refresh: 'refresh',
} as const;

const emptyStream = 0;
const oauthChangeFields = {
  serverId: connectionId,
  changeId: z.uuid(),
};

const changingConfiguration = z.strictObject({
  ...oauthChangeFields,
  status: z.literal(OAuthConfigurationStatus.Changing),
});

const readyConfiguration = z.strictObject({
  ...oauthChangeFields,
  status: z.literal(OAuthConfigurationStatus.Ready),
  configurationDigest: digestSchema,
});

/** Check whether an OAuth configuration change is still pending or has a saved digest. */
export const mcpOAuthConfigurationDataSchema = z.discriminatedUnion('status', [
  changingConfiguration,
  readyConfiguration,
]);

const attemptFields = {
  userId: connectionId,
  serverId: connectionId,
  connectionId,
  profile: connectionId,
  attemptId: digestSchema,
};

const savedReference = {
  secretRef: secretRefSchema,
  uid: connectionId,
  resourceVersion: connectionId,
};

/** Identify the OAuth attempt opened for a personal connection. */
export const connectionOAuthStartedDataSchema = z.strictObject({
  ...attemptFields,
  attemptDigest: digestSchema,
  stateDigest: digestSchema,
  ...savedReference,
  expectedSequence: z.literal(emptyStream),
  appendUntil: timestampSchema,
});

/** Record which worker has claimed the OAuth consent or refresh exchange. */
export const connectionOAuthExchangeClaimedDataSchema = z.strictObject({
  ...attemptFields,
  workerId: connectionId,
  purpose: z.enum([OAuthExchangePurpose.Consent, OAuthExchangePurpose.Refresh]),
  ...savedReference,
  expectedSequence: revisionSchema,
  appendUntil: timestampSchema,
});

/** Bind an OAuth refresh to the settings, scopes and generation it started with. */
export const connectionRefreshStartedDataSchema = z.strictObject({
  ...attemptFields,
  configurationDigest: digestSchema,
  generation: revisionSchema,
  expectedSequence: revisionSchema,
  scopes: scopesSchema,
});
