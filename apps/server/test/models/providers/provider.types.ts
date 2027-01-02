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

/** Describe the submitted choices, including the invalid values sent to test refusals. */
export interface BindingSubmission
{
  /** Identify a saved command when checking replay or conflicting changes. */
  commandId: string;
  /** Compare all providers with the state the administrator reviewed. */
  expectedProviderSequence: number;
  /** Require the target connection to keep its verified revision. */
  expectedRevision: number;
  /** Include the previous connection's revision when moving a choice. */
  expectedSourceRevision?: number;
  /** Reject a change after another administrator has edited this choice. */
  expectedBindingSequence: number;
  /** Test the organisation default, a single assistant or an unsupported target. */
  kind: string;
  /** Name the assistant or organisation whose choice should change. */
  dependantId: string;
  /** Send an alternative task to check that only chat turns are accepted. */
  task: string;
  /** Select or pause the model. */
  action: string;
  /** Omit the model when pausing. */
  model: string | undefined;
  /** Try to override the session's silo to check that the request is rejected. */
  silo?: string;
}
