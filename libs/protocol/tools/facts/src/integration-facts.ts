/** @file Check the saved facts Server returns when an admin opens a tool’s access settings. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { grantStateSchema } from '@opencrane/events-grants/changes';
import { granteeKindSchema } from '@opencrane/events-grants/recipients';
import { accountModeSchema } from '@opencrane/events-tools-catalogue/modes';
import { projectionState } from '@opencrane/protocol-record-receipts/progress';
import { toolGrantMembershipSchema } from '@opencrane/protocol-tools-access/membership';
import { PublicationResult } from '@opencrane/protocol-tools-publication';
import { settingsAvailabilitySchema } from '@opencrane/protocol-tools-register/availability';

const factDate = z.iso.datetime({ offset: true });
const integer = z.int();
const savedPosition = integer.positive();
const nonnegative = integer.nonnegative();
const registered = 'registered';
const installation = z.strictObject({
  status: z.literal(registered),
  eventId: recordIdSchema,
  recordedAt: factDate,
  sequence: savedPosition,
});

/** State what the saved settings establish about an account before a call. */
const accountStatus = z.enum({
  /** The records do not establish whether a connection is available. */
  unknown: 'unknown',
  /** This server accepts calls without an account. */
  no_account_required: 'no_account_required',
  /** A connection may exist but its verification cannot be confirmed. */
  verification_unavailable: 'verification_unavailable',
} as const);

const connection = z.strictObject({
  status: accountStatus,
  accountMode: accountModeSchema.nullable(),
  connectionId: recordIdSchema.nullable(),
  checkedAt: factDate.nullable(),
});

const savedGrantFact = z.strictObject({
  granteeKind: granteeKindSchema,
  granteeId: recordIdSchema,
  state: grantStateSchema,
  eventId: recordIdSchema,
  eventTime: factDate,
  sequence: savedPosition,
  iam: projectionState,
  projection: projectionState,
  membershipStatus: toolGrantMembershipSchema,
});

const grantSource = 'saved_grants';
const maximumGrantsShown = 100;
const grants = z.array(savedGrantFact);
const audience = z.strictObject({
  basis: z.literal(grantSource),
  complete: z.boolean(),
  grantTotal: nonnegative.nullable(),
  sequence: nonnegative,
  projection: projectionState,
  iam: projectionState,
  grants: grants.max(maximumGrantsShown),
});

/** Identify the last publication step that could be checked. */
const publicationStage = z.enum({
  /** Read the saved registration and review. */
  read: 'read',
  /** Prepare the gateway configuration. */
  preparation: 'preparation',
  /** Check which configuration the gateway has applied. */
  observation: 'observation',
  /** Check the saved acknowledgement. */
  receipt: 'receipt',
} as const);

/** Explain why the publication could not be confirmed. */
const publicationReason = z.enum({
  /** A required record or service could not be read. */
  unavailable: 'unavailable',
  /** The requested configuration has not been prepared. */
  not_prepared: 'not_prepared',
  /** The saved review no longer applies. */
  not_current: 'not_current',
  /** The check did not finish in time. */
  deadline: 'deadline',
  /** The gateway has not confirmed this configuration. */
  not_observed: 'not_observed',
} as const);

const text = z.string();
const recordDigest = text.regex(/^[a-f0-9]{64}$/u);
const savedPublicationFact = z.strictObject({
  status: z.enum([
    PublicationResult.Disabled,
    PublicationResult.Applying,
    PublicationResult.Unknown,
    PublicationResult.Ready,
  ]),
  changeRef: recordIdSchema.optional(),
  requestedAt: factDate.optional(),
  observedAt: factDate.optional(),
  generation: savedPosition.optional(),
  recordDigest: recordDigest.optional(),
  stage: publicationStage.optional(),
  reason: publicationReason.optional(),
});

const availability = settingsAvailabilitySchema.extend({
  reviewRevision: savedPosition.nullable(),
  checkedAt: factDate.nullable(),
  expiresAt: factDate.nullable(),
  publication: savedPublicationFact,
});

/** Check the installation and account facts shown with an integration's access settings. */
export const integrationFactsSchema = z.strictObject({
  serverId: recordIdSchema,
  loadedAt: factDate,
  installed: installation,
  connected: connection,
  allowedFor: audience,
  availability,
});
