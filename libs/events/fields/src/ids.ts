/** @file Check record identifiers shared by the Computer, API requests and saved events. */

import { z } from 'zod';

/** Allow 1 to 200 ASCII letters, digits, underscores or hyphens in a record reference. */
export const recordIdPattern = /^[\w-]{1,200}$/u;

const recordIdText = z.string();

/** Check the type and spelling of a record ID before accepting a request or replaying an event. */
export const recordIdSchema = recordIdText.regex(recordIdPattern);
