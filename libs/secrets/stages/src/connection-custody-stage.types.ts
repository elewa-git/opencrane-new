/** @file Match personal and organisation credentials to their validated pending operations. */

import type { z } from 'zod';

import type { custodyStageSchema } from './connection-custody-stage.ts';

/** Allow storage to check both personal and organisation credentials. */
export type CustodyStage = z.infer<typeof custodyStageSchema>;

/** Describe a member’s sign-in attempt, key check or active credential. */
export type ConnectionStage = Extract<CustodyStage, {
  /** The member whose personal connection owns this credential. */
  userId: string;
}>;

/** Bind an organisation credential to the custodian and policy revisions. */
export type CompanyConnectionStage = Extract<CustodyStage, {
  /** The member responsible for this organisation connection. */
  custodianId: string;
}>;
