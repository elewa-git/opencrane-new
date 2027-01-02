/** @file Describe a checked token renewal and the session it belongs to. */
import type { z } from 'zod';
import type { sessionSchema } from '@opencrane/tools-accounts-oauth-start/request';

import type { refreshInput } from '../refresh-request.schema.ts';

/** Renewal details after they have been checked. */
export type Input = z.infer<typeof refreshInput>;

/** Session details after they have been checked. */
export type Session = z.infer<typeof sessionSchema>;
