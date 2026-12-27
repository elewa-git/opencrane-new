/** @file Keep the personal reply and tool checks tied to the validated model request. */

import type { z } from 'zod';

import type { localCall, requestSchema } from './model-request.ts';

/** Distinguish functions with JSON arguments from custom tools with text input. */
export type LocalCall = z.infer<typeof localCall>;

/** Pass only a checked streaming request to model selection and admission. */
export type ModelRequest = z.infer<typeof requestSchema>;
