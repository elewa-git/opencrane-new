/** @file Keep the types used by the dispatcher aligned with the image settings it validates. */
import type { z } from 'zod';
import type { attemptSchema, configurationSchema } from './settings.ts';

/** Identify the saved attempt whose image bytes the worker may request. */
type Attempt = z.infer<typeof attemptSchema>;

/** Describe the operator settings validated before opening the local image bundle. */
type Configuration = z.infer<typeof configurationSchema>;

export type { Attempt, Configuration };
