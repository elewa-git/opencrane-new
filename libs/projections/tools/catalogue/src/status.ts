/** @file Describe the recorded stage or remote refusal after the register checks availability. */
import { RemoteRefusal } from '@opencrane/events-egress';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { sharedStateKindSchema } from '@opencrane/protocol-status';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';

import type { McpCatalogueRow } from './mcp-catalogue.types.ts';

/** Preserve the lifecycle values stored in both the live and replay catalogues. */
export const CatalogueStage = {
  /** An administrator supplied an address or image for validation. */
  Registered: 'registered',
  /** Discovery returned a list that still needs review. */
  Discovered: 'discovered',
  /** The register has a reason why this server could not be accepted. */
  Rejected: 'rejected',
  /** The publication was accepted. A fresh policy check still decides availability. */
  Published: 'published',
  /** An administrator withdrew the server from use. */
  Unpublished: 'unpublished',
  /** A different tool list needs a new review. */
  ToolsChanged: 'tools_changed',
} as const;

const states = sharedStateKindSchema.enum;
const needsInput = 'Needs input';

/** Show the publication time in UTC, independent of the host's time zone. */
function publicationTime(changedAt: string)
{
  const date = new Date(changedAt);
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
  };
  return date.toLocaleString('en-GB', options);
}

/** Describe the stage the caller selected after checking current policy and discovery results. */
export function catalogueStageStatus(
  lifecycle: string, changedAt: string,
): IntegrationRow['status']
{
  switch (lifecycle)
  {
    case CatalogueStage.Registered:
      return { kind: states.checking, label: 'Applying / checking', detail: 'Validating server…' };
    case CatalogueStage.Discovered:
      return { kind: states.needs_input, label: needsInput, detail: 'Pending review' };
    case CatalogueStage.Rejected:
      return {
        kind: states.failed, label: 'Failed',
        detail: 'Validation failed; review before trying again',
      };
    case CatalogueStage.Published:
      return {
        kind: states.ready, label: 'Ready', detail: 'Published ' + publicationTime(changedAt),
      };
    case CatalogueStage.Unpublished:
      return {
        kind: states.disabled, label: 'Disabled', detail: 'Unpublished ' + publicationTime(changedAt),
      };
    case CatalogueStage.ToolsChanged:
      return {
        kind: states.needs_input, label: needsInput, detail: 'Pending review · tools changed',
      };
    default:
      return { kind: states.unknown, label: 'Outcome unknown', detail: 'Check the server status' };
  }
}

/** Explain when a saved publication lacks a current discovery check. */
export function unavailableCatalogueStatus(): IntegrationRow['status']
{
  return { kind: states.disabled, label: 'Unavailable', detail: 'No fresh tool catalogue check' };
}

/** Explain access failures without confusing a login challenge with a denied tool list. */
function remoteRefusal(reason: McpCatalogueRow['rejection_reason']): IntegrationRow['status'] | null
{
  if (reason === null || reason === undefined)
    return null;
  switch (reason)
  {
    case RemoteRefusal.DiscoverySignIn:
      return {
        kind: states.needs_input, label: needsInput,
        detail: 'The server requires sign-in before listing tools. ' +
          'Discovery runs without an account.',
      };
    case RemoteRefusal.DiscoveryDenied:
      return {
        kind: states.failed, label: 'Access denied',
        detail: 'The server denied access to its tool list. Check access with the provider.',
      };
    case RemoteRefusal.Connection:
      return {
        kind: states.needs_input, label: needsInput,
        detail: 'The server needs sign-in or more access before it can list tools.',
      };
    default:
      return null;
  }
}

/** Use the saved stage and any remote refusal when current policy leaves that stage in place. */
export function catalogueRowStatus(row: McpCatalogueRow): IntegrationRow['status']
{
  if (row.source_kind === ToolServerSource.Remote && row.lifecycle === CatalogueStage.Rejected)
  {
    const refusal = remoteRefusal(row.rejection_reason);
    if (refusal)
      return refusal;
  }
  return catalogueStageStatus(row.lifecycle, row.changed_at);
}
