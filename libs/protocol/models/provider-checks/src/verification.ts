/** @file Validate the gateway's reply before settings can report a saved provider check. */
import { z } from 'zod';

import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { providerForbiddenReason } from '@opencrane/protocol-models-providers/refusals';
import { providerChangeReceiptSchema } from '@opencrane/protocol-models-providers/registry';
import { VerificationStatus } from '@opencrane/protocol-models-verification/reply';

const integer = z.int();
const positive = integer.positive();
const receipt = z.object({
  status: providerChangeReceiptSchema.shape.status,
  providerId: providerChangeReceiptSchema.shape.providerId.unwrap(),
  revision: positive,
  operation: z.literal(ProviderEventType.VerificationRequested),
  sequence: positive,
  changeId: providerChangeReceiptSchema.shape.changeId.unwrap(),
});
const unpriced = z.literal(providerForbiddenReason.UnknownPrice);
const refusal = z.object({
  status: z.literal(VerificationStatus.Refused),
  reason: unpriced.optional(),
});
const refusalCodes = new Set([400, 402, 403, 409, 503]);
const invalidReply = 'Could not confirm the provider check';

/** Reject a different connection or revision. Keep the original command for a safe retry. */
async function savedVerification(response: Response, providerId: string, revision: number)
{
  const parsed = receipt.safeParse(await response.json());
  if (!parsed.success)
    throw new Error(invalidReply, { cause: parsed.error });
  const saved = parsed.data;
  if (saved.providerId !== providerId || saved.revision !== revision)
    throw new Error(invalidReply);
  return saved;
}

/** Pass through only a matching request receipt or the gateway's public reason for refusal. */
export async function verificationReply(response: Response, providerId: string, revision: number)
{
  if (response.status === 200)
    return savedVerification(response, providerId, revision);
  if (!refusalCodes.has(response.status))
    throw new Error(invalidReply);
  const parsed = refusal.safeParse(await response.json());
  if (!parsed.success)
    throw new Error(invalidReply, { cause: parsed.error });
  if (parsed.data.reason && response.status !== 403)
    throw new Error(invalidReply);
  return parsed.data;
}
