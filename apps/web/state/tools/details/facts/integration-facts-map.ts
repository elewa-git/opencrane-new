/** @file Turn saved policy and connection details into separate facts on the integration card. */

import type { IntegrationRow, ToolPolicy } from '@opencrane/protocol';
import type { PresentationState } from '../../../../src/app/core/presentation.types';
import { hasRecordedToolChanges } from '../../comparison/tool-changes';

/** Distinguish a failed catalogue check from a failed read of the server list. */
export type ToolsReadState = 'loading' | 'loaded' | 'failed' | 'list-failed';

/** Display one checked fact with its evidence and available recovery action. */
export interface IntegrationFact {
  /** Name the aspect of this connection being described. */
  label: string;
  /** Choose the presentation for the current state. */
  kind: PresentationState;
  /** Show the member the latest checked result. */
  value: string;
  /** Explain which saved detail supports the displayed result. */
  evidence: string;
  /** Offer another attempt only when the original result permits it. */
  safeToRetry?: boolean;
}

/** Keep installation, connection, access and availability distinct on the card. */
export function buildIntegrationFacts(
  row: IntegrationRow,
  policy: ToolPolicy | undefined,
  toolsReadState: ToolsReadState,
  loadedAt: string,
): IntegrationFact[] {
  const facts: IntegrationFact[] = [];
  facts.push(buildInstalledFact(row, loadedAt));
  facts.push(buildConnectedFact());
  facts.push(buildAllowedForFact());
  facts.push(buildAvailabilityFact(policy, toolsReadState));
  if (policy?.driftHeld === true && toolsReadState === 'loaded') {
    const toolsChanged = hasRecordedToolChanges(policy);
    for (const fact of facts) {
      if (fact.label === 'Installed') {
        fact.kind = 'needs_input';
        fact.value = 'Paused';
        fact.evidence = 'The integration is installed, but calls are paused.';
        if (toolsChanged) {
          fact.value = 'Paused: tools changed';
          fact.evidence = 'The integration is installed, but its changed tools need review.';
        }
      }
      if (fact.label === 'Allowed for') {
        fact.kind = 'needs_input';
        fact.value = 'Paused';
        fact.evidence = 'Saved access choices remain, but calls are paused for everyone.';
      }
      if (fact.label === 'Available to the assistant') {
        fact.value = 'Paused';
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
export function buildInstalledFact(row: IntegrationRow, loadedAt: string): IntegrationFact {
  const fact: IntegrationFact = {
    label: 'Installed',
    kind: row.status.kind,
    value: row.status.label,
    evidence: `${row.status.detail} · Loaded at ${formatTime(loadedAt)} UTC`,
  };
  if (row.status.safeToRetry !== undefined) fact.safeToRetry = row.status.safeToRetry;
  return fact;
}

/** Show that a connection cannot yet be confirmed from this reply. */
export function buildConnectedFact(): IntegrationFact {
  return {
    label: 'Connected',
    kind: 'not_configured',
    value: 'Not available yet',
    evidence: "Connection status can't be read yet.",
  };
}

/** Avoid inferring who has access from the saved tool modes. */
export function buildAllowedForFact(): IntegrationFact {
  return {
    label: 'Allowed for',
    kind: 'not_configured',
    value: 'Not available yet',
    evidence: "Access grants for this server can't be read yet. A tool mode alone gives nobody "
      + 'access.',
  };
}

/** Distinguish pending or failed checks from confirmed tool availability. */
export function buildAvailabilityFact(
  policy: ToolPolicy | undefined,
  toolsReadState: ToolsReadState,
): IntegrationFact {
  if (toolsReadState === 'list-failed') {
    return {
      label: 'Available to the assistant',
      kind: 'failed',
      value: 'Not checked',
      evidence: "Not checked: the integration list couldn't be loaded.",
    };
  }
  if (toolsReadState === 'failed') {
    return {
      label: 'Available to the assistant',
      kind: 'failed',
      value: "Couldn't check",
      evidence: 'The tool policy read failed. Refresh to read it again.',
    };
  }
  if (policy?.catalogue &&
      (policy.expiresAt === null || Date.parse(policy.expiresAt) <= Date.now())) {
    return {
      label: 'Available to the assistant', kind: 'blocked', value: 'Paused',
      evidence: 'The last successful tool check has expired. Calls stay paused.',
    };
  }
  if (policy?.published === false) {
    return {
      label: 'Available to the assistant',
      kind: 'blocked',
      value: 'No',
      evidence: 'Not published. The gateway refuses every call to an unpublished server.',
    };
  }
  if (policy?.published !== true) {
    return {
      label: 'Available to the assistant',
      kind: 'checking',
      value: 'Checking',
      evidence: 'The tool policy is being read.',
    };
  }
  return {
    label: 'Available to the assistant',
    kind: 'not_configured',
    value: 'Not available yet',
    evidence: 'Published, but access grants can\'t be read yet, so this can\'t be confirmed.',
  };
}

/** Show the check time in UTC. */
function formatTime(value: string): string {
  const options: Intl.DateTimeFormatOptions = {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
  };
  return new Date(value).toLocaleTimeString('en-GB', options);
}
