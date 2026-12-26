/** @file Read hosted image decisions and current attempts without opening the scanner. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  readHostedInstallation,
  ToolRegistrationEventType,
} from '@opencrane/events-tools-registration/server';
import {
  HostedImageEventType,
  hostedImageCheckedSchema,
  hostedImageCheckRequestedSchema,
} from '@opencrane/events-tools-images';
import { hostedAdmissionSchema } from '@opencrane/protocol/integrations';

import {
  eligibleRequest, matches, modelsResult, resultStatus, rowsFor, validDates,
} from './hosted-admission.ts';
import type { Admission } from './hosted-admission.types.ts';

const checking = hostedAdmissionSchema.shape.status.enum.checking;

/** Start the first check only for the recorded human registration in this silo. */
function queuedAdmission(rows: StoredEvent[], silo: string, serverId: string): Admission | undefined
{
  const first = rows[0]?.event;
  if (!first || first.silo !== silo || first.subject !== `mcp-${serverId}`)
    return;
  const image = readHostedInstallation(first);
  if (!image || image.serverId !== serverId)
    return;
  const { attemptId, platform } = image.installation;
  const locator = image.locator.split('@sha256:');
  const imageDigest = locator[1]!;
  return { serverId, attemptId, platform, imageDigest, queuedAt: first.time, status: checking };
}

/** Rebuild the current attempt from the matching registration and saved results. */
export function foldHostedAdmission(rows: StoredEvent[], silo: string, serverId: string,
  now = new Date()): Admission | undefined
{
  let state = queuedAdmission(rows, silo, serverId);
  if (!state)
    return;
  for (let index = 1; index < rows.length; index++) {
    const event = rows[index]!.event;
    if (event.silo !== silo) {
      continue;
    }
    // Refuse replaced registrations until their separate installation is supported.
    if (event.type === ToolRegistrationEventType.Registered) {
      return;
    }
    if (event.type === HostedImageEventType.CheckRequested) {
      state = requestedAdmission(state, event, rows[0]!.sequence, rows[index - 1]!.sequence);
      continue;
    }
    if (state.checks || !modelsResult(event, silo, serverId)) {
      continue;
    }
    const checked = hostedImageCheckedSchema.safeParse(event.data);
    if (!checked.success || !matches(state, checked.data))
      continue;
    const recordedAt = Date.parse(event.time);
    if (recordedAt > now.getTime() || !validDates(checked.data, recordedAt))
      continue;
    state = { ...state, checks: checked.data.checks,
      status: resultStatus(checked.data, now.getTime()) };
  }
  return state;
}

/** Keep the current state if the request refers to an earlier registration or position. */
function requestedAdmission(state: Admission, event: EventEnvelope,
  registrationRevision: number, previousSequence: number): Admission
{
  const request = hostedImageCheckRequestedSchema.safeParse(event.data);
  if (!request.success || event.subject !== `mcp-${state.serverId}` ||
      event.principal?.kind !== PrincipalKind.Human ||
      request.data.registrationRevision !== registrationRevision ||
      request.data.expectedSequence !== previousSequence ||
      !eligibleRequest(state, request.data, Date.parse(event.time))) {
    return state;
  }
  return { serverId: state.serverId, imageDigest: state.imageDigest, platform: state.platform,
    attemptId: request.data.attemptId, queuedAt: event.time, status: checking };
}

/** Return the decision that applies at the requested time. */
export async function readHostedAdmission(store: EventStore, silo: string, serverId: string,
  now?: Date)
{
  const rows = await rowsFor(store, serverId);
  return foldHostedAdmission(rows, silo, serverId, now ?? new Date());
}

/** Load the active request before fetching image bytes. */
export async function readHostedImageScanAttempt(store: EventStore, silo: string,
  serverId: string)
{
  const admission = await readHostedAdmission(store, silo, serverId);
  if (!admission || admission.status !== checking || admission.checks)
    return;
  // Keep the saved attempt separate from image bytes supplied to the scanner.
  return { silo, serverId: admission.serverId, attemptId: admission.attemptId,
    platform: admission.platform, imageDigest: admission.imageDigest,
    status: checking } as const;
}
