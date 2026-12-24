/** @file Use checked provider details to describe connections, model grants and task routing. */

import type { z } from 'zod';
import { modelAccessGrantSchema } from '@opencrane/protocol-models-access';
import {
  providerRowSchema as providerSchema,
  type providerRegistrySchema as registrySchema,
} from '@opencrane/protocol-models-providers/registry';

/** Use the same provider names as the checked registry. */
export const ProviderKind = providerSchema.shape.provider.enum;

/** Distinguish an assistant’s own grant from the member’s or the group’s. */
export const GranteeKind = modelAccessGrantSchema.shape.granteeKind.enum;

/** Count only current grants when showing the audience of a model. */
export const GrantState = modelAccessGrantSchema.shape.state.enum;

/** A recorded grant can still be waiting for the access list to update. */
export const GrantProjection = modelAccessGrantSchema.shape.projection.enum;

/** Follow a checked connection through setup and the table of enabled models. */
export type ProviderRow = z.infer<typeof providerSchema>;

/** Match each task to the model selected in the saved registry. */
export type TaskRouting = z.infer<typeof registrySchema>['taskRouting'];

/** Use the latest provider facts to decide whether chat can start. */
export const ProviderStatus = {
  /** Keep a retired connection out of new chat choices. */
  Retired: 'retired',
  /** The connection has no key. */
  NeedsKey: 'needs_key',
  /** A key is stored but has not passed a reachability check. */
  Saved: 'saved_unverified',
  /** The model answered a check on this connection. */
  Ready: 'ready',
} as const;
