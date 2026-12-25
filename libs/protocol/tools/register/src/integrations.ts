/** @file Check the organisation list of integration servers and the reason for a refusal. */

import { z } from 'zod';
import { sharedStateKindSchema } from '@opencrane/protocol-status';

const sources = {
  /** The administrator selected an entry in the catalogue. */
  catalogue: 'catalogue',
  /** The administrator supplied a remote address. */
  remote_url: 'remote_url',
  /** The server runs from a registered package. */
  package: 'package',
} as const;

const refusalReasons = {
  /** The caller has no active session. */
  no_session: 'no_session',
  /** The session belongs to a different silo. */
  wrong_silo: 'wrong_silo',
  /** The caller lacks permission to read the organisation register. */
  admin_required: 'admin_required',
} as const;

const refused = 'refused';
const administrator = 'Owner or Admin';
const requiredRole = z.literal(administrator);
const text = z.string();
const nonEmptyText = text.min(1);
const number = z.number();
const integer = number.int();
const toolCount = integer.nonnegative();
const retry = z.boolean();
const source = z.strictObject({
  kind: z.enum(sources),
  label: nonEmptyText,
  detail: nonEmptyText,
});
const status = z.strictObject({
  kind: sharedStateKindSchema,
  label: nonEmptyText,
  detail: nonEmptyText,
  safeToRetry: retry.optional(),
});

/** Check one server with its source, current tool counts and last reported status. */
export const integrationRowSchema = z.strictObject({
  serverId: nonEmptyText,
  name: nonEmptyText,
  source,
  version: nonEmptyText,
  accountModel: nonEmptyText,
  toolsAllowed: toolCount,
  toolsTotal: toolCount.nullable(),
  status,
});

/** Keep each checked list with the time of its successful read. */
export const integrationsResponseSchema = z.strictObject({
  rows: z.array(integrationRowSchema),
  loadedAt: z.iso.datetime({ offset: true }),
});

/** Explain a refused register read without exposing the integration list. */
export const integrationsRefusalSchema = z.strictObject({
  status: z.literal(refused),
  reason: z.enum(refusalReasons),
  requiredRole: requiredRole.optional(),
});
