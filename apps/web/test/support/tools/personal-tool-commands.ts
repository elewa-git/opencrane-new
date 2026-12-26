import {
  connectionSelectionBodySchema, pendingPersonalRevokeSchema, personalProfileMetadataSchema,
} from '@opencrane/protocol/personal-connections';
import { z } from 'zod';

/** Require the explicit assistant list, including an empty list when consent is removed. */
export function assistantChoice(body: BodyInit | null | undefined)
{
  if (typeof body !== 'string')
    throw new Error('Expected a JSON selection');
  const selection = connectionSelectionBodySchema.parse(JSON.parse(body));
  if (!('allowedAssistantIds' in selection) || !selection.allowedAssistantIds)
    throw new Error('Missing assistant choices');
  return { ...selection, allowedAssistantIds: selection.allowedAssistantIds };
}

/** These tests revoke an existing profile, so its saved version must be positive. */
const revoke = z.strictObject({
  changeRef: pendingPersonalRevokeSchema.shape.changeRef,
  expectedSequence: personalProfileMetadataSchema.shape.profileRevision,
});

/** Read the submitted reference from the complete command before matching its receipt. */
export function readRevocation(body: BodyInit | null | undefined)
{
  if (typeof body !== 'string')
    throw new Error('Expected a JSON revocation');
  return revoke.parse(JSON.parse(body));
}
