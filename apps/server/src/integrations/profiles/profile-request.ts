/** @file Check profile requests and limit what each failed request reveals. */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

import { IntegrationStatus } from '../integration-status.ts';

/** Reject unrecognised query fields on individual profiles and changes. */
export const emptyQuery = z.strictObject({});

/** Limit requests to block or disconnect an account to four KiB. */
export const profileBodyLimitBytes = 4096;

const sequence = z.int();
const expectedSequence = sequence.nonnegative();

/** Require the caller’s own reference and the revision they were shown. */
export const profileChange = z.strictObject({ changeRef: recordIdSchema, expectedSequence });

// Require the exact header value so a different representation cannot hide a request body.
const emptyContentLength = '0';

/** Reject payloads on profile reads even when Fastify leaves the body unparsed. */
export function hasGetBody(request: FastifyRequest)
{
  const length = request.headers['content-length'];
  return request.body !== undefined || request.headers['transfer-encoding'] !== undefined ||
    (length !== undefined && length !== emptyContentLength);
}

const failureStatuses = {
  400: IntegrationStatus.Refused,
  401: IntegrationStatus.Refused,
  403: IntegrationStatus.Refused,
  404: IntegrationStatus.Unknown,
  409: IntegrationStatus.Restart,
  503: IntegrationStatus.Unavailable,
} as const;

/** Send the public outcome without passing session, parser or credential details to the browser. */
export function profileFailure(reply: FastifyReply, code: keyof typeof failureStatuses)
{
  const status = failureStatuses[code];
  const response = { status };
  reply.code(code);
  return reply.send(response);
}
