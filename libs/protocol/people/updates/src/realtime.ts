/** @file Check subscription positions and the member updates Server may send over a socket. */
import { z } from 'zod';

const position = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const generation = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
/** Check the last applied position when a client joins or resumes the member feed. */
export const subscribeSchema = z.object({
  type: z.literal('subscribe'), topic: z.literal('members'), since: position, generation: generation.optional(),
}).strict();
/** Check the public fields of one member delivered to an authorised reader. */
export const memberStateSchema = z.object({
  memberId: z.string(), email: z.string(), displayName: z.string().nullable(),
  role: z.enum(['owner', 'admin', 'member']), status: z.enum(['invited', 'joined', 'removed']),
}).strict();
const envelope = { version: z.literal(1), topic: z.literal('members'), position, generation };
/** Keep member changes separate from readiness, reset and refusal notices. */
export const realtimeMessageSchema = z.discriminatedUnion('type', [
  z.object({ ...envelope, type: z.literal('member'), member: memberStateSchema }).strict(),
  z.object({ ...envelope, type: z.literal('ready') }).strict(),
  z.object({ ...envelope, type: z.literal('resync') }).strict(),
  z.object({ ...envelope, type: z.literal('refused') }).strict(),
]);
/** Describe a checked reply including its position and projection generation. */
export type RealtimeMessage = z.infer<typeof realtimeMessageSchema>;
