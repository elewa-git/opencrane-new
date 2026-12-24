/** @file Reproduce the original gateway delivery types and their exact public import. */

/** Start from the original delivery owner. */
export const oldDelivery = 'libs/models/src/gateway-delivery.ts';
/** Cover the first workspace move before Tools took over delivery. */
export const modelsDelivery = 'libs/models/main/src/gateway-delivery.ts';
/** Require a single copy of the checks in the current tool catalogue. */
export const toolsDelivery = 'libs/tools/catalogue/src/gateway/gateway-delivery.ts';
/** Locate the declaration compared with the original gateway reader. */
export const configurationTypes = 'libs/events/main/src/gateway-configuration.ts';
/** Preserve the exact source type used by the delivery worker. */
export const configuration = 'type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;';
/** Keep the fields required by the original delivery code. */
export const acknowledgement = [
  "export type GatewayAcknowledgement = Pick<Configuration, 'generation' | 'recordDigest' | 'members'> &",
  '  { position: number };',
].join('\n');
/** Require a type import from the actual owner of the checked routes. */
export const acknowledgementImport = "import type { GatewayAcknowledgement } from '@opencrane/events';";
