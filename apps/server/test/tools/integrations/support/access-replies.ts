/** @file Validate integration access replies before comparing them with the saved grants. */

import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import { modelAccessCandidatesResponseSchema } from '@opencrane/protocol-models-access';
import {
  toolAudienceChangeSchema, toolAudienceSchema,
} from '@opencrane/protocol-tools-access';

import { IntegrationExample } from './examples.ts';

const receipt = toolAudienceChangeSchema.omit({ currentSequence: true, projection: true });
const text = z.string();
const failure = z.strictObject({ status: text, reason: text.optional() });
const unconfirmed = z.strictObject({ status: z.literal(IntegrationExample.Unconfirmed) });

/** Read the complete grant list, including the progress of both projections. */
export function readAudience(response: LightMyRequestResponse)
{
  return toolAudienceSchema.parse(response.json());
}

/** Check every candidate and the continuation cursor before a browser requests another page. */
export function readCandidates(response: LightMyRequestResponse)
{
  return modelAccessCandidatesResponseSchema.parse(response.json());
}

/** Match a write to the saved tool server, recipient command and event. */
export function readReceipt(response: LightMyRequestResponse)
{
  return receipt.parse(response.json());
}

/** Require the current sequence and projection progress on command recovery. */
export function readChange(response: LightMyRequestResponse)
{
  return toolAudienceChangeSchema.parse(response.json());
}

/** Reject private fields alongside an unconfirmed receipt. */
export function readMissing(response: LightMyRequestResponse)
{
  return unconfirmed.parse(response.json());
}

/** A refusal may carry a reason but no private integration details. */
export function readFailure(response: LightMyRequestResponse)
{
  return failure.parse(response.json());
}
