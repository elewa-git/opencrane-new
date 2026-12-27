/** @file Check the saved MCP decision before a credential can be used for one tool call. */
import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  approvalUsed, DecisionEventType, DecisionOutcome, DecisionRoute,
} from '@opencrane/events-decisions';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { toolDispatchStartId } from '@opencrane/events-tools-calls/dispatch';
import type { CompanyCredentialRelease, CredentialRelease as Release }
  from '@opencrane/events-tools-credentials/types';
import { CredentialOwner, maximumReleaseLifetimeMs }
  from '@opencrane/events-tools-credentials/values';

import { refuse } from './refusal.ts';

/** Refuse a future, expired or overlong release before reading its decision. */
export function requireLifetime(release: Release)
{
  const now = Date.now();
  if (release.issuedAt > now || release.expiresAt <= now ||
      release.expiresAt - release.issuedAt > maximumReleaseLifetimeMs ||
      release.expiresAt <= release.issuedAt)
    refuse();
}

/** Match the approved tool and its lease to the first saved decision. */
export function requireDecision(rows: StoredEvent[], decisionId: string, release: Release)
{
  const event = rows[0]?.event;
  const parsed = decisionRecordedDataSchema.safeParse(event?.data);
  if (!event || !validDecisionEvent(rows, decisionId, release) || !parsed.success)
    refuse();
  const decision = parsed.data;
  const expected = {
    ...decision,
    route: DecisionRoute.Mcp,
    outcome: DecisionOutcome.Allow,
    release,
    requesterId: release.userId,
    assistantId: release.assistantId,
    conversationId: release.conversationId,
    turnId: release.turnId,
    requestId: release.requestId,
    permitId: release.permitId,
    serverId: release.serverId,
    toolName: release.toolName,
  };
  if (!isDeepStrictEqual(decision, expected))
    refuse();
  if (release.ownerKind === CredentialOwner.Company &&
      !companyDecisionMatches(event, decision, release))
    refuse();
  return event;
}

/** Accept only the original decision and at most one matching start of dispatch. */
function validDecisionEvent(rows: StoredEvent[], decisionId: string, release: Release)
{
  const event = rows[0]?.event;
  const started = rows[1]?.event;
  const validStart = rows.length === 2 && started?.type === DecisionEventType.ToolDispatchStarted &&
    started.id === toolDispatchStartId(release.requestId);
  return (rows.length === 1 || validStart) && event?.id === decisionId &&
    event.type === DecisionEventType.Recorded && event.source === EventSource.Models &&
    event.principal?.kind === PrincipalKind.System && event.principal.id === EventSource.Models;
}

/** Require the decision to use the approval named by the company release. */
function companyDecisionMatches(event: EventEnvelope,
  decision: ReturnType<typeof decisionRecordedDataSchema.parse>,
  release: CompanyCredentialRelease)
{
  return decision.reason === approvalUsed &&
    event.correlation.approval === release.approvalId;
}
