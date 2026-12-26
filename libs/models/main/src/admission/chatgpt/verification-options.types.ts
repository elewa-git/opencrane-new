/** @file Restrict the personal plan client to the signed commands of one installation. */
import type { tokenIssuer } from '@opencrane/auth/tokens';

type ProviderTokens = Awaited<ReturnType<typeof tokenIssuer>>;

/** Give chat the private verification address and only the token operations it needs. */
export interface ProviderVerificationOptions
{
  /** Leave the client offline if the installation has no signing key or command port. */
  verification?: {
    /** Send signed service requests only to Agent Gateway. */
    gatewayCommandUrl: string;
    /** Issue only the passes needed to verify a connection or link a personal account. */
    tokens: Pick<ProviderTokens, 'providerVerification'> &
      Partial<Pick<ProviderTokens, 'chatGptLink'>>;
  };
}

/** Sign a member’s plan command with the client for the same silo. */
export type PersonalPlanClientOptions = ProviderVerificationOptions & {
  /** Check account access in this silo. */
  silo: string;
};
