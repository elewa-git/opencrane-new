/** @file Keep every parsed command field intact until the private route checks its signature. */

import { z } from 'zod';

// JSON.parse checks the syntax. Keep objects and arrays exactly as parsed, including
// their key order. Only the authenticated command schema can interpret their fields.
const container = z.custom<object>(z.util.isObject);
const list = z.custom<object>(Array.isArray);
const overflow = z.literal([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]);

/** Keep each original JSON value intact until its signature has been checked. */
export const signedValue = z.union([
  container, list, z.string(), z.number(), overflow, z.boolean(), z.null(),
]);
