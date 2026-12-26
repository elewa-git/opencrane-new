/** @file Keep historical account keys distinct from the stricter IDs on new activations. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Accept non-empty identifiers saved before profiles had activation details. */
const id = z.string().min(1);

/** Check the lower-case digest used for endpoint, account and consent records. */
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/u);

/** Require a record ID for profiles and revisions created with activation details. */
const connectionId = recordIdSchema;

export { connectionId, digestSchema, id };
