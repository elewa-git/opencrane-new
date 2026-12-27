// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Jente Rosseel
// Adapt the OC1 Secret and HMAC checks. Keep their notice in connection-custody.NOTICE.
/** @file Derive the private object name and recovery labels for a connection generation. */

import { sha256Hex } from '@opencrane/events-digest';

import { companyStage } from './connection-custody-values.ts';
import type { CustodyStage } from './connection-custody-stage.types.ts';

/** Separate OpenCrane labels and annotations from Kubernetes metadata. */
const prefix = 'opencrane.ai/';

/** Keep the same length in saved object names and labels across restarts. */
const digestLength = 40;

/** Keep only the recovery fields readable. Hash all other values before labelling the Secret. */
const recoveryFields = [
  'endpointDigest', 'operationId', 'expectedSequence', 'appendUntil',
] satisfies (keyof CustodyStage)[];
const annotationFields = new Set<string>(recoveryFields);

/** Give retries of the same connection generation a stable storage name. */
function nameFor(input: CustodyStage)
{
  const coordinates = [input.siloId, input.connectionId, input.profileId];
  let identity = JSON.stringify(coordinates);
  if (input.purpose === companyStage)
    identity += companyStage;
  if (input.attemptId !== undefined)
    identity += JSON.stringify(['oauth-attempt', input.attemptId]);

  const digest = sha256Hex(identity);
  const name = digest.slice(0, digestLength);
  if (input.attemptId !== undefined)
    return `mcp-${name}-attempt`;
  return `mcp-${name}-g${input.generation}`;
}
/** Identify the connection and operation that the stored object belongs to. */
function metadataFor(input: CustodyStage)
{
  const labels: Record<string, string> = { 'app.kubernetes.io/managed-by': 'opencrane-server' };
  const annotations: Record<string, string> = {};
  for (const [field, value] of Object.entries(input)) {
    if (annotationFields.has(field)) {
      annotations[`${prefix}${field}`] = String(value);
    } else {
      const digest = sha256Hex(String(value));
      const labelDigest = digest.slice(0, digestLength);
      labels[`${prefix}${field}`] = `sha256-${labelDigest}`;
    }
  }
  return { labels, annotations };
}

/** Keep the operation and its deadline available for recovery without the credential. */
function recordFor(input: CustodyStage)
{
  return { operationId: input.operationId, reference: nameFor(input),
    expectedSequence: input.expectedSequence, appendUntil: input.appendUntil };
}

export { metadataFor, nameFor, prefix, recordFor };
