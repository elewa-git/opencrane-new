/** @file Check the organisation list of integration servers and the reason for a refusal. */

import { z } from 'zod';
import { sharedStateKindSchema } from '@opencrane/protocol-status';

/** Check one server with its source, current tool counts and last reported status. */
export const integrationRowSchema = z.object({
  serverId: z.string().min(1),
  name: z.string().min(1),
  source: z.object({
    kind: z.enum(['catalogue', 'remote_url', 'package']),
    label: z.string().min(1),
    detail: z.string().min(1),
  }).strict(),
  version: z.string().min(1),
  accountModel: z.string().min(1),
  toolsAllowed: z.number().int().nonnegative(),
  toolsTotal: z.number().int().nonnegative().nullable(),
  status: z.object({
    kind: sharedStateKindSchema,
    label: z.string().min(1),
    detail: z.string().min(1),
    safeToRetry: z.boolean().optional(),
  }).strict(),
}).strict();

/** Keep each checked list with the time of its successful read. */
export const integrationsResponseSchema = z.object({
  rows: z.array(integrationRowSchema),
  loadedAt: z.iso.datetime({ offset: true }),
}).strict();

/** Explain a refused register read without exposing the integration list. */
export const integrationsRefusalSchema = z.object({
  status: z.literal('refused'),
  reason: z.enum(['no_session', 'wrong_silo', 'admin_required']),
  requiredRole: z.literal('Owner or Admin').optional(),
}).strict();

/** Describe a checked row of the organisation register. */
export type IntegrationRow = z.infer<typeof integrationRowSchema>;

/** Pair all permitted register rows with their read time. */
export type IntegrationsResponse = z.infer<typeof integrationsResponseSchema>;
