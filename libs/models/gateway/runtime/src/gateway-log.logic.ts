/**
 * @file
 * Turn the gateway's own log lines into usage records without keeping private request data.
 *
 * Raw lines can hold member or provider details. Only the fields read here leave the process.
 */
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import {
  GatewayRefusalOutcome, GatewayRefusalReason, ObservationOutcome, EffectReason,
} from '@opencrane/events-effects/values';
import { GatewayUsage } from '@opencrane/events-effects/gateway-usage';
import { toolObservation, toolObservationSchema } from '@opencrane/tools-dispatch/observation';

// These responses can arrive after an upstream request has already run.
const MAYBE_DISPATCHED = new Set([408, 504]);

/** Read a numeric log field only when its value is a safe integer. */
function logNumber(line: string, field: string): number | undefined {
  const value = new RegExp(`\\b${field}=(\\d+)(?=\\s|$)`, 'u').exec(line)?.[1];
  const number = value === undefined ? undefined : Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

/**
 * Accept only these records from the usage file. Anything else stops the report from being saved.
 */
export const observation = z.union([
  toolObservationSchema,
  GatewayUsage.Uncertain,
  z.strictObject({
    id: z.uuid(),
    outcome: z.enum(GatewayRefusalOutcome),
    reason: z.enum(GatewayRefusalReason),
  }),
  GatewayUsage.Measured,
  GatewayUsage.Failed,
]);

/** Keep reportable usage and refusals without saving the gateway's raw log line. */
export function gatewayUsage(line: string) {
  // Keep configuration probes out of call usage. They send no model or tool request.
  const configurationCheck = /\broute=default\/configuration(?=\s|$)/u;
  const egressRoute = /\broute=default\/egress(?:-capability)?(?=\s|$)/u;
  if (configurationCheck.test(line) || egressRoute.test(line)) {
    return undefined;
  }
  const tool = toolObservation(line);
  if (tool) return tool;
  const status = logNumber(line, 'http\\.status');
  // Models records provider checks and personal replies without a company reservation.
  // Keep authentication failures that stop at the gateway.
  const providerRoute =
    /\broute=default\/provider-(?:openai|anthropic)-(?:reachability|test)(?=\s|$)/u;
  const personalRoute = /\broute=default\/personal-model(?=\s|$)/u;
  if ((providerRoute.test(line) || personalRoute.test(line)) && status !== 401) {
    return undefined;
  }
  const id = /\breservation="([a-f0-9-]{36})"/u.exec(line)?.[1];
  if (!id) {
    if (status === undefined) return undefined;
    // JWT failures have no decision. Refusals use the decision's response id, never a request header.
    const requestId = status === 401 ? undefined : z.uuid().safeParse(/\bdecisionRequestId="([^"]+)"/u.exec(line)?.[1]).data;
    return refusalObservation(requestId ?? randomUUID(), status);
  }
  const usage = nativeUsage(line, id);
  if (usage) return usage;
  return providerFailureObservation(id, line, status);
}

/** Distinguish a reported rejection from a call whose charge is still unknown. */
function providerFailureObservation(id: string, line: string, status?: number)
{
  const maybeDispatched = status !== undefined && MAYBE_DISPATCHED.has(status);
  const hasTransportError = /\berror=/u.test(line);
  // A rejection without usage is treated as zero cost; it does not prove the provider did not run.
  const isDefiniteRejection = status !== undefined && status >= 400 && status < 600 &&
    !maybeDispatched && !hasTransportError;
  if (isDefiniteRejection)
    return { id, outcome: ObservationOutcome.Error };
  const transportFailed = hasTransportError || maybeDispatched;
  const uncertainReason = transportFailed ? EffectReason.TransportFailure : EffectReason.MissingUsage;
  return { id, uncertainReason };
}

/** Record why a request stopped before the provider returned usage. */
function refusalObservation(id: string, status: number)
{
  const outcome = status >= 400 ? GatewayRefusalOutcome.Error : GatewayRefusalOutcome.Unknown;
  let reason: typeof GatewayRefusalReason[keyof typeof GatewayRefusalReason];
  if (status === 401) {
    reason = GatewayRefusalReason.TokenRefused;
  } else if (status >= 400) {
    reason = GatewayRefusalReason.DispatchDenied;
  } else {
    reason = GatewayRefusalReason.ObservationMissing;
  }
  return { id, outcome, reason };
}

/** Collect the token counts reported for this gateway request. */
function nativeUsage(line: string, id: string) {
  const token = z.int().nonnegative();
  const parsed = z.object({ id: z.uuid(), inputTokens: token, outputTokens: token,
    cachedInputTokens: token, cacheWriteTokens: token }).safeParse({ id,
    inputTokens: logNumber(line, 'inputTokens'), outputTokens: logNumber(line, 'outputTokens'),
    cachedInputTokens: line.includes('cachedInputTokens=') ? logNumber(line, 'cachedInputTokens') : 0,
    cacheWriteTokens: line.includes('cacheWriteTokens=') ? logNumber(line, 'cacheWriteTokens') : 0,
  });
  if (!parsed.success || parsed.data.cachedInputTokens + parsed.data.cacheWriteTokens > parsed.data.inputTokens) return undefined;
  return parsed.data;
}

/** List startup messages that never contain request data. */
const safeStartupLines = new Set(['Error: readiness server starts', 'Caused by:']);

/** Keep private request data out of gateway startup errors. */
export function safeGatewayStderr(line: string)
{
  const trimmed = line.trim();
  // Expose only known startup failures. Other diagnostics can contain private request data.
  if (/\baddress (?:already )?in use\b/iu.test(trimmed)) {
    if (trimmed.startsWith('Error:')) {
      return 'Error: Address already in use';
    }
    return 'Address already in use';
  }
  if (safeStartupLines.has(trimmed)) {
    return trimmed;
  }
  if (!trimmed) {
    return '';
  }
  return '[gateway detail withheld]';
}
