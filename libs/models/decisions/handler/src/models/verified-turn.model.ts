/** @file Describe a turn whose computer and member were checked. */
import type { verifyTurn } from '../turn-verification.procedure-step.ts';

/** Hold the turn, its history and its spending root after they have been checked. */
export type VerifiedTurn = Awaited<ReturnType<typeof verifyTurn>>;
