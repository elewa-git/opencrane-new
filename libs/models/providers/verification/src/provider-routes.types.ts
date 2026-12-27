/** @file Describe the private services needed to check a provider command and its saved access. */
import type { Binding } from '@opencrane/authz/client';
import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';
import type { DecisionIssuer } from '@opencrane/models-decisions-commands/types';

/** Keep provider credentials separate from the gateway address used to verify a connection. */
export interface ProviderVerificationOptions
{
  /** Read only the credential referenced by the authorised provider revision. */
  secrets: ProviderSecrets;
  /** Send connection checks through the gateway serving this silo. */
  gatewayUrl: string;
  /** Give only the verification agent the paid request and its single-use reservation. */
  sendProviderTest: (
    gatewayUrl: string,
    model: string,
    permission: string,
    command: string,
    reservationId: string,
  ) => Promise<Response>;
}

/** Use the same token issuer, access rules and key service as the decision listener. */
export interface ProviderRouteOptions
{
  /** Verify the service token with the trusted issuer's current keys. */
  identity: DecisionIssuer;
  /** Check the caller against the membership of the same silo. */
  binding: Binding;
  /** Leave verification unavailable when no credential service is configured. */
  providers: ProviderVerificationOptions | undefined;
}
