/** @file Describe a checked request to take or return control of a computer. */
import type { z } from 'zod';

import type { requestSchema } from '../control-request.schema.ts';

/** Describe one request for control after its fields have been checked. */
export type ControlRequest = z.infer<typeof requestSchema>;
