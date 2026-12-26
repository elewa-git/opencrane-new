import type { Binding } from '@opencrane/authz/client';
import type { ProviderVerificationOptions, verifyProviderCapability } from './provider-verification.ts';

/** Use the same token issuer, access rules and key service as the decision listener. */
export interface ProviderRouteOptions
{
  identity: Parameters<typeof verifyProviderCapability>[0];
  binding: Binding;
  providers: ProviderVerificationOptions | undefined;
}
