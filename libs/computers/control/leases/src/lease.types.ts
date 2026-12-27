/** @file Describe the commands and permission check needed to change a desktop writer lease. */
import type { z } from 'zod';

import type { endSchema, grantSchema, renewSchema, returnSchema } from './commands.ts';

/** Bind the first lease to one session, Server process and original expiry. */
export type Grant = z.infer<typeof grantSchema>;
/** Identify the existing lease and its proposed expiry. */
export type Renew = z.infer<typeof renewSchema>;
/** Identify the session that must stop accepting desktop input. */
export type Return = z.infer<typeof returnSchema>;
/** Give the reason for closing a session, even if delivery could not be confirmed. */
export type End = z.infer<typeof endSchema>;
/** Reject a change when the requester no longer has permission. */
export type AccessCheck = () => Promise<void>;
