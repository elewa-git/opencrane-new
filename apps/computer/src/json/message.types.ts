/** @file Describe values checked at a Computer JSON boundary before reading domain fields. */

import type { z } from 'zod';
import type { messageJsonSchema } from '@opencrane/protocol-json';

/** A scalar, array or object accepted by the shared message validator. */
export type JsonValue = z.output<typeof messageJsonSchema>;

/** Named message fields. A lookup can still be absent and must be checked by the reader. */
export type JsonObject = Record<string, JsonValue>;
