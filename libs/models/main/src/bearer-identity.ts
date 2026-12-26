/** @file Identify the published tool for a personal key and bind its subject to the review. */

import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';

import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

type ReviewedTool = ReturnType<typeof toolPolicyFromRows>['tools'][number];

/** Report an unverified identity to the account route without returning the underlying failure. */
export class BearerIdentityRefused extends Error
{
}

const unavailable = 'Identity check unavailable';

const registrationFields = { kind: z.literal(ToolServerSource.Remote), locator: z.url() };
const registrationSchema = z.object(registrationFields);

/** Find the registered address independently of any URL supplied by the member. */
function isRegistration(row: StoredEvent)
{
  return row.event.type === ToolRegistrationEventType.Registered;
}

/** Resolve one free, read-only identity tool from the administrator's published review. */
export function reviewedIdentity(rows: StoredEvent[])
{
  const policy = toolPolicyFromRows(rows);
  if (!policy.identityTool)
    return undefined;

  /** Resolve the tool from the current catalogue and return its reviewed revision. */
  function namedIdentity(tool: ReviewedTool)
  {
    return tool.name === policy.identityTool;
  }

  const tool = policy.tools.find(namedIdentity);
  if (!policy.serverId || !policy.catalogue || !tool?.readOnly || !tool.reviewed || tool.costCents !== 0 ||
      policy.accountMode !== ToolAccountMode.Personal || !policy.published)
    throw new Error(unavailable);

  const registration = rows.findLast(isRegistration);
  const source = registrationSchema.parse(registration?.event.data);
  return {
    serverId: policy.serverId,
    sequence: policy.sequence,
    locator: source.locator,
    toolName: tool.name,
    toolRevision: tool.revision,
    catalogueRevision: policy.catalogue.schemaDigest,
  };
}

type IdentityReview = NonNullable<ReturnType<typeof reviewedIdentity>>;

/** Bind a verified subject to the saved registration and the reviewed tool revision. */
export function identityEvidence(review: IdentityReview, subject: string)
{
  const account = {
    issuer: review.locator,
    subject,
    scopes: [],
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
  const { toolName, toolRevision } = review;
  return { toolName, toolRevision, account };
}
