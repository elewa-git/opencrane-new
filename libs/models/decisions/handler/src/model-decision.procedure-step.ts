/**
 * @file
 * Decide whether a turn may send a request to an AI model.
 *
 * A call paid by the organisation gets a spending reservation. A call on a member's own plan is
 * answered by Models itself and never reaches the paid route.
 */
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { DecisionOutcome } from '@opencrane/events-decisions';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import { requireConnectedClient } from '@opencrane/models-decision-request';
import { DecisionDestination } from '@opencrane/models-decisions-turn-claims/token';
import { modelPermission } from '@opencrane/models-providers-policy';
import { grantModelCall } from '@opencrane/models-decisions-retries';
import { sendStandInReply } from '@opencrane/models-chatgpt-stand-in-replies';
import { modelAdmission } from '@opencrane/models-decisions-model-admission/model-admission';

import type { PendingRequest } from './models/pending-request.model.ts';
import type { PreparedCall } from './models/prepared-call.model.ts';
import type { Destination } from './models/call-destination.model.ts';

const organisationPayer = 'organisation';

/** Reserve paid calls against the request ID that obtained the original reservation. */
export async function modelDecision(
  pending: PendingRequest, prepared: PreparedCall, destination: Destination,
)
{
  const { req, res, services, audit } = pending;
  const { actor, binding, providers, confirmation } = services;
  const { raw, managedRoute, activity, fresh, turn, conversation, grants, callIdentity,
    turnToken, admittedAt, confirmTurnOrigin } = prepared;

  /** Save the permit under the original request when recovering a reservation. */
  async function allowModel(reservation: string, originalRequestId: string)
  {
    audit.requestId = originalRequestId;
    return audit.record(DecisionOutcome.Allow, 'model_allowed', reservation);
  }
  const request = { raw, managedRoute, managedCallsEnabled: activity.managedCallsEnabled,
    fresh, conversation, turn, grants };
  const admission = await modelAdmission(actor, binding, callIdentity, request, confirmation);
  if (destination.kind === DecisionDestination.Personal) {
    requireConnectedClient(req, res);
    return sendStandInReply(res, admission, destination.grants);
  }
  if (admission.payer !== organisationPayer)
    throw new AuthorityRefused('Personal dispatch unavailable');
  const { call } = admission;
  audit.contextDigest = call.contextDigest;
  const { credential, modelCall } = await modelPermission(
    call, audit.requestId, turnToken, activity, fresh.deadline, providers);
  requireConnectedClient(req, res);
  const granted = await grantModelCall(actor, modelCall, raw,
    fresh, admittedAt, allowModel);
  await confirmTurnOrigin();
  const reservation = granted.reservationId;
  audit.requestId = granted.requestId;
  res.setHeader(DecisionRefusal.RequestIdHeader, audit.requestId);
  if (credential !== undefined)
    res.setHeader('x-provider-key', credential);
  res.setHeader('x-reservation-id', reservation);
  res.end('{}');
}
