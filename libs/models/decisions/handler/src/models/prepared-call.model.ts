/** @file Describe a call whose private context and access check are ready. */
import type { prepareCall } from '../call-preparation.procedure-step.ts';

/** Hold the verified turn with its private context and the shared access check. */
export type PreparedCall = Awaited<ReturnType<typeof prepareCall>>;
