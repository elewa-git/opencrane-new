/** @file Derive the two socket message types from the same checks as Web and Server. */
import type { z } from 'zod';
import type { clientMessageSchema, serverMessageSchema } from './messages.ts';

/** Let Web stores distinguish updates by the topic and type sent by Server. */
export type ServerMessage = z.infer<typeof serverMessageSchema>;

/** Describe the requests that a browser may send over its connection. */
export type ClientMessage = z.infer<typeof clientMessageSchema>;
