/** @file Describe a tool list that was handed to the running gateway. */
import type { gatewayConfigurationSchema } from '@opencrane/events-tools-gateway';

/** One numbered version of the reviewed tool list, checked when it is read. */
export type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;

/** Remember the exact control response expected from the child that loaded this file. */
export interface Delivery
{
  /** Identify the approved list and generation that must still be current. */
  record: Configuration;
  /** Check the reviewed routes before the process-specific control route was added. */
  configDigest: string;
  /** Match the control reply byte for byte. */
  response: string;
  /** Challenge this process at its generation-specific path. */
  path: string;
}
