/** @file Validate one instruction before a private process handles the test marker. */
import { z } from 'zod';

import { PersistenceTool } from './persistence-tools.types.ts';

const stop = z.object({ stop: z.literal(true) });
const held = z.object({ held: z.literal(true) });
const text = z.string();
const canary = text.regex(/^[a-f0-9]{48,128}$/u);
const tool = z.enum(PersistenceTool);
const attempt = z.object({ tool, canary });

/** Honour Stop first and check the held turn before considering a tool attempt. */
export const persistenceRequest = z.union([stop, held, attempt]);
