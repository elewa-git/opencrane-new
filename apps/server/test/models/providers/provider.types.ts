/** @file Describe the provider events used to check model selection and changes to access. */

import type { EventPayload } from '@opencrane/events-definitions/types';

/** Save one event and optionally leave the permission store behind to test stale access. */
export interface ProviderFixtureEvent
{
  /** Select the provider, member or assistant history that owns this change. */
  subject: string;
  /** Match the data to the saved event definition. */
  type: string;
  /** Supply the fields checked by that definition. */
  data: EventPayload;
  /** Set to false to preserve the old grants while the reader sees a new event. */
  apply?: boolean;
}

/** Allow a binding check to replay the exact command used for a previous event. */
export interface ProviderCommandEvent extends ProviderFixtureEvent
{
  /** Keep the supplied reference or let the fixture issue a new one. */
  commandId?: string | undefined;
}

/** Override the signed session and browser origin for an access check. */
export interface ProviderCaller
{
  /** Identify the member named in the session. */
  sub?: string;
  /** Submit the request from the chosen browser origin. */
  origin?: string;
  /** Name the organisation claimed by the session. */
  orgId?: string;
}
