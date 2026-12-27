// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Jente Rosseel
// Adapt the OC1 Secret and HMAC checks. Keep their notice in connection-custody.NOTICE.
/** @file Derive the private object name and recovery labels for a connection generation. */

import { sha256Hex } from '@opencrane/events-digest';
import { createHash } from 'node:crypto';
import type { CustodyStage } from './connection-custody-stage.ts';

/** Separate OpenCrane labels and annotations from Kubernetes metadata. */
const prefix = 'opencrane.ai/';

/** Give retries of the same connection generation a stable storage name. */
function nameFor(input: CustodyStage)
{
  const coordinates = [input.siloId, input.connectionId, input.profileId];
  const hash = createHash('sha256');
  hash.update(JSON.stringify(coordinates));
  if (input.purpose === 'company') {
    hash.update('company');
  }
  if (input.attemptId !== undefined) {
    hash.update(JSON.stringify(['oauth-attempt', input.attemptId]));
    return `mcp-${hash.digest('hex').slice(0, 40)}-attempt`;
  }
  return `mcp-${hash.digest('hex').slice(0, 40)}-g${input.generation}`;
}
/** Identify the connection and operation that the stored object belongs to. */
function metadataFor(input: CustodyStage)
{
  const labels: Record<string, string> = { 'app.kubernetes.io/managed-by': 'opencrane-server' };
  const annotations: Record<string, string> = {};
  for (const [field, value] of Object.entries(input)) {
    if (['endpointDigest', 'operationId', 'expectedSequence', 'appendUntil'].includes(field)) {
      annotations[`${prefix}${field}`] = String(value);
    } else {
      const digest = sha256Hex(String(value));
      const labelDigest = digest.slice(0, 40);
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
