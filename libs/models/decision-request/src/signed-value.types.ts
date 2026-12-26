/** @file Describe the private command before a route checks its signature and fields. */

import type { z } from 'zod';

import type { signedValue } from './signed-value.validator.ts';

/** Retain the original JSON for verification. Only a signed command can supply budget fields. */
export type UnverifiedCommand = z.output<typeof signedValue>;
