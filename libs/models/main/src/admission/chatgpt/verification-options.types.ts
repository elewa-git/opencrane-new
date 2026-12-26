import type { tokenIssuer } from '@opencrane/auth/tokens';

type ProviderTokens = Awaited<ReturnType<typeof tokenIssuer>>;

/** Give chat the private verification address and only the token operations it needs. */
export interface ProviderVerificationOptions {
  verification?: { decisionUrl: string;
    tokens: Pick<ProviderTokens, 'providerVerification'> & Partial<Pick<ProviderTokens, 'chatGptLink'>> };
}

/** Sign a member’s plan command with the client for the same silo. */
export type PersonalPlanClientOptions = ProviderVerificationOptions & {
  silo: string;
};
