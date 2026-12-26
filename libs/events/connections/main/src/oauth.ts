/** @file Check OAuth configuration changes, consent attempts and the workers claiming them. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

import { connectionId, digestSchema } from './identifiers.ts';
import { secretRefSchema } from './secret-reference.ts';

const oauthChangeFields = {
  serverId: recordIdSchema,
  changeId: z.uuid(),
};
const changingConfigurationFields = { ...oauthChangeFields,
  status: z.literal('changing') };
const readyConfigurationFields = { ...oauthChangeFields,
  status: z.literal('ready'),
  configurationDigest: z.string().regex(/^[0-9a-f]{64}$/u) };
/** Check whether an OAuth configuration change is still pending or has a saved digest. */
export const mcpOAuthConfigurationDataSchema = z.discriminatedUnion('status', [
  z.strictObject(changingConfigurationFields),
  z.strictObject(readyConfigurationFields),
]);

/** Identify the OAuth attempt opened for a personal connection. */
export const connectionOAuthStartedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, connectionId, profile: connectionId,
  attemptId: digestSchema, attemptDigest: digestSchema, stateDigest: digestSchema,
  secretRef: secretRefSchema, uid: connectionId, resourceVersion: connectionId,
  expectedSequence: z.literal(0), appendUntil: z.int().positive(),
});

/** Record which worker has claimed the OAuth consent or refresh exchange. */
export const connectionOAuthExchangeClaimedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, connectionId, profile: connectionId,
  attemptId: digestSchema, workerId: connectionId, purpose: z.enum(['consent', 'refresh']),
  secretRef: secretRefSchema, uid: connectionId, resourceVersion: connectionId,
  expectedSequence: z.int().positive(), appendUntil: z.int().positive(),
});

/** Bind an OAuth refresh to the settings, scopes and generation it started with. */
export const connectionRefreshStartedDataSchema = z.strictObject({
  userId: connectionId, serverId: connectionId, connectionId, profile: connectionId,
  attemptId: digestSchema, configurationDigest: digestSchema,
  generation: z.int().positive(), expectedSequence: z.int().positive(),
  scopes: z.array(z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/u)).max(64),
});
