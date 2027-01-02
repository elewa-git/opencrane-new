/** @file Identify the organisation and services that one Admin API listener can use. */

import type { AuthConfig } from '@opencrane/auth/config';
import type { GroupOptions } from '@opencrane/people-groups/options';

/** Supply the session checks and current permission history for a single installation. */
export interface AdminSettings
{
  /** Verify the session and restrict changes to the configured browser origin. */
  auth: AuthConfig;
  /** Check the current member and record changes in the same silo's event store. */
  permissions: GroupOptions;
  /** Keep settings readable while a restored installation is closed to writes. */
  readOnly: boolean;
  /** Use the installation's Pod IP or leave this out for a loopback listener. */
  address?: string;
  /** Use zero to ask the operating system for a free local port. */
  port: number;
}

/** Let the caller direct traffic to the listener and shut it down independently. */
export interface AdminListener
{
  /** Local HTTP address of this instance. */
  url: string;
  /** Stop accepting new requests and wait for requests in progress to finish. */
  close(): Promise<void>;
}
