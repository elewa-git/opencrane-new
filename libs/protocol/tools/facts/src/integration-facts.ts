/** @file Check the saved facts Server returns when an admin opens a tool’s access settings. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { grantStateSchema } from '@opencrane/events-grants/changes';
import { granteeKindSchema } from '@opencrane/events-grants/recipients';
import { accountModeSchema } from '@opencrane/events-tools-catalogue/modes';
import { projectionState as factProgress } from '@opencrane/protocol-record-receipts/progress';
import { toolGrantMembershipSchema } from '@opencrane/protocol-tools-access/membership';
import { settingsAvailabilitySchema } from '@opencrane/protocol-tools-register/availability';

const factId = recordIdSchema;
const factDate = z.iso.datetime({ offset: true });
const savedGrantFact = z.strictObject({
  granteeKind: granteeKindSchema, granteeId: factId,
  state: grantStateSchema, eventId: factId, eventTime: factDate,
  sequence: z.int().positive(), iam: factProgress, projection: factProgress,
  membershipStatus: toolGrantMembershipSchema,
});
const savedPublicationFact = z.strictObject({
  status: z.enum(['disabled', 'applying', 'unknown', 'ready']),
  changeRef: factId.optional(), requestedAt: factDate.optional(), observedAt: factDate.optional(),
  generation: z.int().positive().optional(),
  recordDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  stage: z.enum(['read', 'preparation', 'observation', 'receipt']).optional(),
  reason: z.enum(['unavailable', 'not_prepared', 'not_current', 'deadline', 'not_observed']).optional(),
});
/** Check the installation and account facts shown with an integration's access settings. */
export const integrationFactsSchema = z.strictObject({
  serverId: factId, loadedAt: factDate,
  installed: z.strictObject({
    status: z.literal('registered'), eventId: factId, recordedAt: factDate,
    sequence: z.int().positive(),
  }),
  connected: z.strictObject({
    status: z.enum(['unknown', 'no_account_required', 'verification_unavailable']),
    accountMode: accountModeSchema.nullable(),
    connectionId: factId.nullable(), checkedAt: factDate.nullable(),
  }),
  allowedFor: z.strictObject({
    basis: z.literal('saved_grants'), complete: z.boolean(), grantTotal: z.int().nonnegative().nullable(),
    sequence: z.int().nonnegative(), projection: factProgress, iam: factProgress,
    grants: z.array(savedGrantFact).max(100),
  }),
  availability: settingsAvailabilitySchema.extend({
    reviewRevision: z.int().positive().nullable(), checkedAt: factDate.nullable(),
    expiresAt: factDate.nullable(), publication: savedPublicationFact,
  }),
});
