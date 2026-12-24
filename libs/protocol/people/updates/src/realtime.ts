/** @file Check subscription positions and the member updates Server may send over a socket. */
import { z } from 'zod';

import { MemberFeed } from './member-feed.ts';

/** Identify the role the member held when this change was recorded. */
const roles = ['owner', 'admin', 'member'] as const;
/** Keep an invitation and a removal distinct from an active membership. */
const membershipStates = ['invited', 'joined', 'removed'] as const;

const text = z.string();
const numeric = z.number();
const integer = numeric.int();
const nonnegative = integer.nonnegative();
const cursor = nonnegative.max(Number.MAX_SAFE_INTEGER);
const topic = z.literal(MemberFeed.Topic);

/** Check the last applied position when a client joins or resumes the member feed. */
export const subscribeSchema = z.strictObject({
  type: z.literal(MemberFeed.Subscribe),
  topic,
  since: cursor,
  generation: cursor.optional(),
});

/** Check the public fields of one member delivered to an authorised reader. */
export const memberStateSchema = z.strictObject({
  memberId: text,
  email: text,
  displayName: text.nullable(),
  role: z.enum(roles),
  status: z.enum(membershipStates),
});

const envelope = {
  version: z.literal(MemberFeed.Version),
  topic,
  position: cursor,
  generation: cursor,
};

/** Keep member changes separate from readiness, reset and refusal notices. */
export const realtimeMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...envelope, type: z.literal(MemberFeed.Changed), member: memberStateSchema }),
  z.strictObject({ ...envelope, type: z.literal(MemberFeed.Ready) }),
  z.strictObject({ ...envelope, type: z.literal(MemberFeed.Resync) }),
  z.strictObject({ ...envelope, type: z.literal(MemberFeed.Refused) }),
]);
