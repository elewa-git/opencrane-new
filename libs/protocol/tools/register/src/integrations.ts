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

/** Tell a caller why the organisation register is unavailable to this session. */
export const IntegrationRefusal = {
  /** The caller has no active session. */
  no_session: 'no_session',
  /** The session belongs to a different silo. */
  wrong_silo: 'wrong_silo',
  /** The caller lacks permission to read the organisation register. */
  admin_required: 'admin_required',
} as const;

/** Refuse a register read or tool change when the request lacks the required access. */
export const integrationRefused = 'refused';

const administrator = 'Owner or Admin';

/** Require an administrator or owner for a read or change outside a member's personal settings. */
export const integrationAdminRequired = {
  /** Refuse to return any installation details. */
  status: integrationRefused,
  /** Report that the session lacks an administrative role. */
  reason: IntegrationRefusal.admin_required,
  /** Tell the caller which roles have access. */
  requiredRole: administrator,
} as const;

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
  status: z.literal(integrationRefused),
  reason: z.enum(IntegrationRefusal),
  requiredRole: requiredRole.optional(),
});
