/** @file Read just the turn, reservation and charge identifiers needed to close a routine run. */

import { z } from 'zod';

const text = z.string();
// Older charges can lack a routine allocation. Leave them outside this run.
const optionalRootId = text.optional();

/** Locate the turn that spent this allowance before accepting a Computer closure. */
export const turnIdentity = z.object({ rootId: optionalRootId, turnId: text, task: text });

/** Select only reservations made against this occurrence’s allowance. */
export const reservationRoot = z.object({ rootId: optionalRootId });

/** Match a saved charge to its original spending reservation. */
export const settlementIdentity = z.object({ reservationId: text });
