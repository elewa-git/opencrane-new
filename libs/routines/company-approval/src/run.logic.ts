/** @file Match a proposed company tool call to the run admitted for this routine. */
import { foldRoutineHistory } from '@opencrane/authz/routine-history';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import {
  RoutineStatus, type RoutineState,
} from '@opencrane/events-routines-state/models/routine-state';
import type { CompanyCredentialRelease as Release } from '@opencrane/events-tools-credentials/types';

type Run = NonNullable<RoutineState['activeRun']>;

/** Compare the run's original owner, assistant, payer and company account with the release. */
function matchesDefinition(run: Run, release: Release)
{
  const definition = run.definition;
  return definition.ownerId === release.ownerId &&
    definition.assistantId === release.assistantId &&
    definition.payingGroupId === release.payingGroupId &&
    definition.connectionKind === ConnectionOwner.Company &&
    definition.connectionId === release.connectionId &&
    definition.profileId === release.profileId &&
    definition.profileRevision === release.profileRevision &&
    definition.connectionRevision === release.connectionRevision &&
    definition.companyAccountId === release.companyAccountId;
}

/** Replay the complete routine stream, including any repeated results from earlier runs. */
function savedRoutine(rows: StoredEvent[])
{
  let state: RoutineState | undefined;
  const completed = new Map<string, Run>();
  for (const row of rows) {
    state = foldRoutineHistory(state, row.event, completed);
  }
  return state;
}

/**
 * Return the scopes accepted at admission only for the same open run and definition.
 * Supply the complete history for this routine. Invalid history can fail replay.
 */
export function approvedRunScopes(rows: StoredEvent[], release: Release)
{
  const state = savedRoutine(rows);
  const run = state?.activeRun;
  if (!state || state.status !== RoutineStatus.Active || state.stopRequested ||
      !state.activation || !run || run.occurrenceId !== release.occurrenceId ||
      run.rootId !== release.rootId ||
      run.conversationId !== release.conversationId || run.turnId !== release.turnId ||
      run.controlRevision !== state.definition?.controlRevision ||
      !matchesDefinition(run, release)) {
    return undefined;
  }
  return run.definition.scopes;
}
