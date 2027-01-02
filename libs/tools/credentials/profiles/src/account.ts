/** @file Match the saved personal profile and verified account to a member’s selection. */
import type { z } from 'zod';

import { ActivationReason } from '@opencrane/events-connections/accounts';
import type { connectionCreatedDataSchema } from '@opencrane/events-connections/accounts';
import type {
  connectionSelectedDataSchema, ProfileAction,
} from '@opencrane/events-connections/profiles';

import type { AccountIdentity } from './profile.types.ts';

type Activation = NonNullable<z.infer<typeof connectionCreatedDataSchema>['activation']>;
type Saved = z.infer<typeof connectionCreatedDataSchema> & { activation: Activation };
type Selection = Extract<
  z.infer<typeof connectionSelectedDataSchema>,
  { action: typeof ProfileAction.Select }
>;

/** Use the confirmed OAuth account or the identity verified for this bearer key, if present. */
export function connectionAccount(activation: Activation)
{
  if (activation.reason === ActivationReason.OAuthConfirmed)
    return activation.account;
  return verifiedBearerAccount(activation);
}

/** Compare both fields because different providers can assign the same subject. */
export function sameAccountIdentity(first: AccountIdentity, second: AccountIdentity)
{
  return first.issuer === second.issuer && first.subject === second.subject;
}

/** Check the owner, server and connection before the caller compares revisions and permissions. */
export function selectedProfileMatches(saved: Saved, selection: Selection)
{
  return saved.userId === selection.userId && saved.serverId === selection.serverId &&
    saved.profile === selection.profileId && saved.activation.connectionId === selection.connectionId;
}

/** Return bearer verification only when the member's saved generation includes that evidence. */
export function verifiedBearerAccount(activation: Activation)
{
  if (activation.reason === ActivationReason.OAuthConfirmed)
    return undefined;
  return activation.verification?.account;
}

/** Reject a known account change. The caller must separately require verification before use. */
export function sameSavedAccount(before: Activation | undefined, after: Activation)
{
  const original = before && connectionAccount(before);
  const replacement = connectionAccount(after);
  return !original || !replacement || sameAccountIdentity(original, replacement);
}
