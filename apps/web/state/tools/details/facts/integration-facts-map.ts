/** @file Turn saved policy and connection details into separate facts on the integration card. */

import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import { hasRecordedToolChanges } from '../../comparison/tool-changes';
import { PresentationState } from '../../../../src/app/core/presentation.types';
import { type IntegrationFact, ToolsReadState } from './integration-facts.types';

const installedLabel = 'Installed';
const connectedLabel = 'Connected';
const allowedForLabel = 'Allowed for';
const availabilityLabel = 'Available to the assistant';
const paused = 'Paused';
const unavailable = 'Not available yet';

/** Keep installation, connection, access and availability distinct on the card. */
export function buildIntegrationFacts(
  row: IntegrationRow,
  policy: ToolPolicy | undefined,
  toolsReadState: ToolsReadState,
  loadedAt: string,
): IntegrationFact[]
{
  const facts: IntegrationFact[] = [];
  facts.push(buildInstalledFact(row, loadedAt));
  facts.push(buildConnectedFact());
  facts.push(buildAllowedForFact());
  facts.push(buildAvailabilityFact(policy, toolsReadState));
  if (policy?.driftHeld === true && toolsReadState === ToolsReadState.Loaded) {
    const toolsChanged = hasRecordedToolChanges(policy);
    for (const fact of facts) {
      if (fact.label === installedLabel) {
        fact.kind = PresentationState.NeedsInput;
        fact.value = paused;
        fact.evidence = 'The integration is installed, but calls are paused.';
        if (toolsChanged) {
          fact.value = 'Paused: tools changed';
          fact.evidence = 'The integration is installed, but its changed tools need review.';
        }
      }
      if (fact.label === allowedForLabel) {
        fact.kind = PresentationState.NeedsInput;
        fact.value = paused;
        fact.evidence = 'Saved access choices remain, but calls are paused for everyone.';
      }
      if (fact.label === availabilityLabel) {
        fact.value = paused;
        fact.evidence = 'Calls stay paused until the current publication is confirmed.';
        if (toolsChanged) {
          fact.evidence = 'Every call stays paused while changed tools need review.';
        }
      }
    }
  }
  return facts;
}

/** Date the installation status with the last successful register read. */
export function buildInstalledFact(row: IntegrationRow, loadedAt: string): IntegrationFact
{
  const fact: IntegrationFact = {
    label: installedLabel,
    kind: row.status.kind,
    value: row.status.label,
    evidence: `${row.status.detail} · Loaded at ${formatTime(loadedAt)} UTC`,
  };
  if (row.status.safeToRetry !== undefined)
    fact.safeToRetry = row.status.safeToRetry;
  return fact;
}

/** Show that a connection cannot yet be confirmed from this reply. */
export function buildConnectedFact(): IntegrationFact
{
  return {
    label: connectedLabel,
    kind: PresentationState.NotConfigured,
    value: unavailable,
    evidence: "Connection status can't be read yet.",
  };
}

/** Avoid inferring who has access from the saved tool modes. */
export function buildAllowedForFact(): IntegrationFact
{
  return {
    label: allowedForLabel,
    kind: PresentationState.NotConfigured,
    value: unavailable,
    evidence: "Access grants for this server can't be read yet. A tool mode alone gives nobody "
      + 'access.',
  };
}

/** Distinguish pending or failed checks from confirmed tool availability. */
export function buildAvailabilityFact(
  policy: ToolPolicy | undefined,
  toolsReadState: ToolsReadState,
): IntegrationFact
{
  if (toolsReadState === ToolsReadState.ListFailed) {
    return {
      label: availabilityLabel,
      kind: PresentationState.Failed,
      value: 'Not checked',
      evidence: "Not checked: the integration list couldn't be loaded.",
    };
  }
  if (toolsReadState === ToolsReadState.Failed) {
    return {
      label: availabilityLabel,
      kind: PresentationState.Failed,
      value: "Couldn't check",
      evidence: 'The tool policy read failed. Refresh to read it again.',
    };
  }
  if (policy?.catalogue &&
      (policy.expiresAt === null || Date.parse(policy.expiresAt) <= Date.now())) {
    return {
      label: availabilityLabel, kind: PresentationState.Blocked, value: paused,
      evidence: 'The last successful tool check has expired. Calls stay paused.',
    };
  }
  if (policy?.published === false) {
    return {
      label: availabilityLabel,
      kind: PresentationState.Blocked,
      value: 'No',
      evidence: 'Not published. The gateway refuses every call to an unpublished server.',
    };
  }
  if (policy?.published !== true) {
    return {
      label: availabilityLabel,
      kind: PresentationState.Checking,
      value: 'Checking',
      evidence: 'The tool policy is being read.',
    };
  }
  return {
    label: availabilityLabel,
    kind: PresentationState.NotConfigured,
    value: unavailable,
    evidence: 'Published, but access grants can\'t be read yet, so this can\'t be confirmed.',
  };
}

/** Show the check time in UTC. */
function formatTime(value: string): string
{
  const options: Intl.DateTimeFormatOptions = {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
  };
  return new Date(value).toLocaleTimeString('en-GB', options);
}
