/** @file Describe a checked withdrawal of facts from a turn. */
import type { withdrawalFor } from '../withdrawal-evidence.logic.ts';

/** Keep the checked turn, the reason for the withdrawal and the id of its receipt together. */
export type Withdrawal = ReturnType<typeof withdrawalFor>;
