/** @file Explain whether a hosted tool can proceed to review without a lasting secret. */
import { z } from 'zod';

import {
  hostedCredentialContractSchema,
  startupCredentialContractSchema,
} from '@opencrane/events-tools-credentials/startup';
import {
  CredentialDelivery,
  CredentialMaterial,
  CredentialMode,
  StartupRefusal,
} from '@opencrane/events-tools-credentials/values';

const savedValue = z.json();
const optionalValue = savedValue.optional();

/** Keep a missing declaration distinct from a malformed one that requires a refusal. */
export const startupRegistrationSchema = z.object({
  locator: z.string(),
  credentialContract: optionalValue,
  installation: optionalValue,
});

/** Reject lasting secrets and require the reviewed image for a startup credential. */
export function startupContractRejection(locator: string, raw: z.JSONType | undefined)
{
  const declared = hostedCredentialContractSchema.safeParse(raw);
  if (!declared.success)
    return StartupRefusal.Unverified;

  const contract = declared.data;
  if (contract.credentialMode === CredentialMode.PerCall)
    return undefined;

  if (contract.credentialMode === CredentialMode.Lasting ||
      contract.delivery === CredentialDelivery.Environment ||
      contract.materialKind === CredentialMaterial.RawBearer)
    return StartupRefusal.LastingSecret;

  const checked = startupCredentialContractSchema.safeParse(contract);
  if (!checked.success)
    return StartupRefusal.Unverified;

  const expectedSuffix = `@sha256:${checked.data.imageDigest}`;
  if (!locator.endsWith(expectedSuffix))
    return StartupRefusal.Unverified;

  return undefined;
}
