/** @file Keep raw image history and checks shared by the reader, request and private scanner. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import {
  HostedImageEventType,
  HostedImageVerdict,
  type hostedImageCheckedSchema,
  type hostedImageCheckRequestedSchema,
  hostedImageScanClaimedSchema,
} from '@opencrane/events/hosted-image';
import { losslessJson } from '@opencrane/events/lossless-json';
import type { hostedAdmissionSchema } from '@opencrane/protocol/integrations';

/** Describe a checked result before deciding whether it still applies. */
type Result = z.infer<typeof hostedImageCheckedSchema>;
/** Describe the current outcome for the registered tool. */
type Admission = z.infer<typeof hostedAdmissionSchema>;

/** Check the requested image and attempt before the scanner adds its own claim ID. */
const imageScanClaimInput = hostedImageScanClaimedSchema.omit({ claimantId: true });
type ImageScanClaimInput = z.infer<typeof imageScanClaimInput>;
/** Limit trust in scanner databases and completed checks to one day in milliseconds. */
const day = 86_400_000;

/** Reject future checks and results based on an outdated scanner database. */
function validDates(result: Result, at: number) {
  for (const check of Object.values(result.checks)) {
    if (check.verdict === HostedImageVerdict.NotRun)
      continue;
    const checked = Date.parse(check.checkedAt);
    const expiry = Date.parse(check.expiresAt);
    if (checked > at || expiry <= checked || expiry - checked > day) return false;
    if ('databaseUpdatedAt' in check) {
      const updated = Date.parse(check.databaseUpdatedAt);
      if (updated > checked || at - updated > day) return false;
    }
  }
  return true;
}

/** Report missing checks before a failed or expired result. */
function resultStatus(result: Result, now: number): Admission['status'] {
  let unavailable = false;
  let expired = false;
  let failed = false;
  for (const check of Object.values(result.checks)) {
    if (check.verdict === HostedImageVerdict.Fail)
      failed = true;
    if (check.verdict === HostedImageVerdict.NotRun)
      continue;
    if (check.verdict === HostedImageVerdict.Unavailable)
      unavailable = true;
    if (now >= Date.parse(check.expiresAt)) expired = true;
    if ('databaseUpdatedAt' in check && now >= Date.parse(check.databaseUpdatedAt) + day) {
      expired = true;
    }
  }
  if (unavailable) return 'unavailable';
  if (failed) return 'rejected';
  if (expired) return 'expired';
  return 'admitted';
}

/** Accept only the next attempt for a rejected or expired check on the same image. */
function eligibleRequest(state: Admission,
  request: z.infer<typeof hostedImageCheckRequestedSchema>, at: number) {
  if (!state.checks || state.serverId !== request.serverId ||
      state.imageDigest !== request.imageDigest || state.platform !== request.platform ||
      request.attemptId !== state.attemptId + 1) {
    return false;
  }
  const status = resultStatus({ ...state, checks: state.checks }, at);
  return status === 'rejected' || status === 'expired';
}

/** Require the original system identity and the exact silo and server. */
function modelsResult(event: EventEnvelope, silo: string, serverId: string) {
  return event.type === HostedImageEventType.Checked && event.silo === silo &&
    event.subject === `mcp-${serverId}` && event.source === 'models' &&
    event.principal?.kind === 'system' && event.principal.id === 'models';
}
/** Keep results and claims tied to a single image and platform. */
function matches(state: Admission, result: ImageScanClaimInput) {
  return state.serverId === result.serverId && state.attemptId === result.attemptId &&
    state.imageDigest === result.imageDigest && state.platform === result.platform;
}
/** Use the same lossless digest for the stored and supplied values. */
function same(first: unknown, second: unknown) {
  const firstJson = JSON.stringify(first);
  const secondJson = JSON.stringify(second);
  const firstDigest = losslessJson(firstJson).digest;
  const secondDigest = losslessJson(secondJson).digest;
  return firstDigest === secondDigest;
}
/** Read the registration and checks under one history deadline. */
async function rowsFor(store: EventStore, serverId: string) {
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(`mcp-${serverId}`, 1, performance.now() + 10_000)) {
    rows.push(row);
  }
  return rows;
}

export {
  day, imageScanClaimInput, validDates, resultStatus, eligibleRequest, modelsResult,
  matches, same, rowsFor,
};
export type { Result, Admission };
