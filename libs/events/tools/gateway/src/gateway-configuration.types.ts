/** @file Describe the routes confirmed by the current gateway process before a call. */
import type { gatewayConfigurationSchema } from './gateway-configuration.ts';

// Bind a running gateway to the exact entries and stream position it has acknowledged.
type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;
/** Bind the loaded generation and its members to the stream position checked for this process. */
export type GatewayAcknowledgement = Pick<Configuration, 'generation' | 'recordDigest' | 'members'> &
  {
    /** Keep the stream position used to verify this generation before a tool call. */
    position: number
  };
