/** @file Bind a website permission reply to one request without sending any website names. */
import { z } from 'zod';

import { egressDomainsEvent } from '@opencrane/events-egress/domains';
import { digestSchema } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Ask only about the current member's right to save one specific website list. */
export const websitePermissionRequest = z.strictObject({
  nonce: z.uuid(),
  silo: recordIdSchema,
  memberId: recordIdSchema,
  operation: z.literal(egressDomainsEvent.type),
  changeDigest: digestSchema,
});

const text = z.string();
const subject = text.min(1);
const integer = z.int();
const position = z.tuple([subject, integer.nonnegative()]);
const authorityStreams = 2;
const positionList = z.array(position);
const positions = positionList.length(authorityStreams);
const approvedFields = { request: websitePermissionRequest, allowed: z.literal(true), positions };
const approved = z.strictObject(approvedFields);
const refused = z.strictObject({ request: websitePermissionRequest, allowed: z.literal(false) });

/** Return the member and ownership positions only after checking both saved and live access. */
export const websitePermissionReply = z.discriminatedUnion('allowed', [approved, refused]);

/** Treat a malformed private request as a service failure and keep its details off browser replies. */
export function checkedWebsiteRequest(request: z.infer<typeof websitePermissionRequest>)
{
  const result = websitePermissionRequest.safeParse(request);
  if (!result.success)
    throw new Error('Invalid website permission request');
  return result.data;
}

/** Refuse malformed, substituted or repeated answers before using any returned positions. */
export function checkedWebsiteReply(
  expected: z.infer<typeof websitePermissionRequest>, reply: z.infer<typeof websitePermissionReply>,
)
{
  const result = websitePermissionReply.safeParse(reply);
  if (!result.success)
    throw new Error('Invalid website permission reply');

  const { request } = result.data;
  if (request.nonce !== expected.nonce || request.silo !== expected.silo ||
      request.memberId !== expected.memberId || request.operation !== expected.operation ||
      request.changeDigest !== expected.changeDigest)
    throw new Error('Website permission request changed');

  return result.data;
}
