import type { tokenIssuer } from '@opencrane/auth';

type ProviderTokens = Awaited<ReturnType<typeof tokenIssuer>>;

/** Give chat the private verification address and only the token operations it needs. */
export interface ProviderVerificationOptions {
  verification?: { decisionUrl: string;
    tokens: Pick<ProviderTokens, 'providerVerification'> & Partial<Pick<ProviderTokens, 'chatGptLink'>> };
}
