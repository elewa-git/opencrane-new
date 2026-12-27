/** @file Register the tool catalogue, connection choices and grants on shared resources. */
import {
  AccountEventType,
  connectionCreatedRecordSchema,
  connectionRefreshedRecordSchema,
} from '@opencrane/events-connections/accounts';
import {
  OAuthConfigurationStatus,
  OAuthEventType,
  OAuthExchangePurpose,
  connectionOAuthExchangeClaimedDataSchema,
  connectionOAuthStartedDataSchema,
  connectionRefreshStartedDataSchema,
  mcpOAuthConfigurationDataSchema,
} from '@opencrane/events-connections/oauth';
import {
  ProfileAction,
  ProfileEventType,
  ProfileReason,
  companyOptInSetDataSchema,
  connectionDisabledDataSchema,
  connectionOperationClosedDataSchema,
  connectionRevokedDataSchema,
  connectionSelectedDataSchema,
} from '@opencrane/events-connections/profiles';
import { event } from '@opencrane/events-definitions';
import { DIGEST_EXAMPLE } from '@opencrane/events-definitions/example';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { GrantEventType } from '@opencrane/events-grants/changes';
import {
  mcpHostedStartObservedSchema,
  ToolDiscoveryEventType,
  ToolInspectionOutcome,
  mcpServerDiscoveredDataSchema,
  mcpCatalogueCheckedDataSchema,
  mcpToolsChangedDataSchema,
} from '@opencrane/events-tools-catalogue';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import {
  mcpServerPublishedDataSchema,
  mcpServerUnpublishedDataSchema,
} from '@opencrane/events-tools-catalogue/publication';
import {
  mcpServerRejectedDataSchema,
  mcpServerReviewedDataSchema,
  mcpToolModeSetDataSchema,
  ToolReviewEventType,
} from '@opencrane/events-tools-catalogue/review';
import {
  personalToolChoiceDataSchema, ToolPermissionEventType,
} from '@opencrane/events-tools-permissions';
import {
  mcpServerRegisteredDataSchema,
  ToolRegistrationEventType,
} from '@opencrane/events-tools-registration/server';

import { mcpDispatchAdmittedDataSchema, ToolAdmissionEventType }
  from '@opencrane/events-tools-calls/dispatch';
import {
  HostedImageEventType,
  HostedImageVerdict,
  hostedImageCheckedSchema,
  hostedImageCheckRequestedSchema,
  hostedImageScanClaimedSchema,
} from '@opencrane/events-tools-images';

const CHANGED_DIGEST_EXAMPLE = 'fedcba9876543210'.repeat(4);

const receipt = { verdict: HostedImageVerdict.Pass, checkedAt: '2026-10-15T00:00:00.000Z',
  expiresAt: '2026-10-16T00:00:00.000Z', engineVersion: '1', reportDigest: DIGEST_EXAMPLE };
const scanReceipt = { ...receipt, databaseDigest: DIGEST_EXAMPLE,
  databaseUpdatedAt: receipt.checkedAt };

/** Pair each tool, connection and access record with the validator readers use on replay. */
export const mcpEvents = [
  event(ToolPermissionEventType.ModeSet, 'permission',
    'A person chose Ask or Block for one tool in all their chats.',
    personalToolChoiceDataSchema, { memberId: 'alice', serverId: 'mcp_1',
      toolName: 'search', mode: ToolMode.Ask, expectedSequence: 0 }),
  event(OAuthEventType.ConfigurationRecorded, 'mcp',
    'A trusted settings editor started or finished one OAuth configuration change.',
    mcpOAuthConfigurationDataSchema,
    { serverId: 'mcp_1', changeId: '9e734f62-1f2f-442a-b014-ff2373fae62d',
      status: OAuthConfigurationStatus.Ready, configurationDigest: DIGEST_EXAMPLE }),
  event(HostedImageEventType.ScanClaimed, 'mcp', 'Models claimed one hosted image scan attempt.',
    hostedImageScanClaimedSchema, { serverId: 'mcp_1', attemptId: 1,
      imageDigest: DIGEST_EXAMPLE, platform: 'linux/amd64',
      claimantId: '9e734f62-1f2f-442a-b014-ff2373fae62d' }),
  event(HostedImageEventType.CheckRequested, 'mcp', 'An admin requested another image check.',
    hostedImageCheckRequestedSchema, { serverId: 'mcp_1', attemptId: 2,
      imageDigest: DIGEST_EXAMPLE, platform: 'linux/amd64',
      registrationRevision: 1, expectedSequence: 2 }),
  event(HostedImageEventType.Checked, 'mcp', 'Models recorded dated image check results.',
    hostedImageCheckedSchema, { serverId: 'mcp_1', attemptId: 1, imageDigest: DIGEST_EXAMPLE,
      platform: 'linux/amd64', checks: { signature: receipt, licence: receipt,
        vulnerability: scanReceipt, malware: scanReceipt } }),
  event(ToolDiscoveryEventType.HostedStartObserved, 'mcp',
    'Models recorded the exact hosted workload before capturing its tools.',
    mcpHostedStartObservedSchema, { serverId: 'mcp_1', imageDigest: DIGEST_EXAMPLE,
      platform: 'linux/amd64', podUid: 'pod_1', workloadSpecDigest: DIGEST_EXAMPLE,
      runGeneration: 1, admissionExpiresAt: '2026-10-10T12:05:00.000Z' }),
  // MCP catalogue, grants and connections
  event(
    ToolRegistrationEventType.Registered,
    'mcp',
    'An admin registered a new MCP server in the catalogue (draft).',
    mcpServerRegisteredDataSchema,
    { serverId: 'mcp_1', kind: 'remote', locator: 'https://mcp.example.com', registeredBy: 'mem_1',
      catalogueRef: 'catalogue:odoo' },
  ),
  event(
    ToolDiscoveryEventType.Discovered,
    'mcp',
    "Discovery read the server's tool list and schema digests.",
    mcpServerDiscoveredDataSchema,
    { serverId: 'mcp_1', toolCount: 3, schemaDigest: DIGEST_EXAMPLE,
      serverInfo: { name: 'Odoo', version: '1.4.2' } },
  ),
  event(
    ToolDiscoveryEventType.Checked, 'mcp',
    'A tool catalogue check recorded fresh unchanged evidence or a failure.',
    mcpCatalogueCheckedDataSchema,
    {
      serverId: 'mcp_1',
      outcome: ToolInspectionOutcome.Unchanged,
      schemaDigest: DIGEST_EXAMPLE,
      checkedAt: '2026-10-10T12:00:00.000Z',
      expiresAt: '2026-10-10T12:05:00.000Z',
    },
  ),
  event(
    ToolReviewEventType.Reviewed, 'mcp',
    'An owner or admin reviewed exact saved tools and chose their modes.',
    mcpServerReviewedDataSchema,
    { serverId: 'mcp_1', catalogueDigest: DIGEST_EXAMPLE, connectionId: 'installed',
      accountMode: ToolAccountMode.None, policyRevision: 1, reviewedBy: 'mem_1', tools: [] },
  ),
  event(
    ToolRegistrationEventType.Rejected,
    'mcp',
    'Validation (SSRF guard or image scan) failed, so the server was rejected.',
    mcpServerRejectedDataSchema,
    { serverId: 'mcp_1', reason: 'ssrf_guard_failed' },
  ),
  event(
    ToolReviewEventType.ModeSet,
    'mcp',
    'An admin set a tool to Allow automatically, Ask, or Block.',
    mcpToolModeSetDataSchema,
    { serverId: 'mcp_1', toolName: 'odoo.write', mode: ToolMode.Ask, setBy: 'mem_1' },
  ),
  event(
    ToolAdmissionEventType.DispatchAdmitted, 'mcp',
    'A one-use call was admitted before later tool policy or hold changes.',
    mcpDispatchAdmittedDataSchema,
    { serverId: 'mcp_1', connectionId: 'installed', requestId: 'call_1',
      toolName: 'odoo.write', toolRevision: DIGEST_EXAMPLE,
      schemaDigest: DIGEST_EXAMPLE, generation: 'instance-1' },
  ),
  event(
    ToolReviewEventType.Published,
    'mcp',
    'An admin saved publication intent; older records retain their legacy meaning.',
    mcpServerPublishedDataSchema,
    { serverId: 'mcp_1', publishedBy: 'mem_1' },
  ),
  event(
    ToolReviewEventType.Unpublished,
    'mcp',
    'An admin unpublished an MCP server, removing its gateway route.',
    mcpServerUnpublishedDataSchema,
    { serverId: 'mcp_1', unpublishedBy: 'mem_1' },
  ),
  event(
    ToolDiscoveryEventType.ToolsChanged,
    'mcp',
    "A drift check found a registered MCP server's tool list or schemas changed.",
    mcpToolsChangedDataSchema,
    { serverId: 'mcp_1', previousSchemaDigest: DIGEST_EXAMPLE,
      newSchemaDigest: CHANGED_DIGEST_EXAMPLE },
  ),
  event(
    GrantEventType.Given,
    'grant',
    'A shared resource was granted to a person, team or assistant.',
    grantGivenDataSchema,
    { resourceType: 'mcp_server', resourceId: 'mcp_1', granteeId: 'team_1',
      granteeKind: 'team', grantedBy: 'mem_1' },
  ),
  event(
    GrantEventType.Revoked,
    'grant',
    'A grant on a shared resource was revoked.',
    grantRevokedDataSchema,
    { resourceType: 'mcp_server', resourceId: 'mcp_1', granteeId: 'team_1', revokedBy: 'mem_1' },
  ),
  event(
    ProfileEventType.CompanyOptInSet, 'connection',
    'An admin recorded or removed company account opt-in for one exact installation.',
    companyOptInSetDataSchema,
    { serverId: 'mcp_1', connectionId: 'installed_1', registrationRevision: 1,
      enabled: true, changedBy: 'mem_1', expectedSequence: 0 },
  ),
  event(
    ProfileEventType.Selected, 'connection',
    'A person explicitly selected a personal or company account revision or cleared their choice.',
    connectionSelectedDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', connectionId: 'installed_1',
      action: ProfileAction.Select,
      profileId: 'personal_1', profileRevision: 1, expectedSequence: 0 },
  ),
  event(
    OAuthEventType.RefreshStarted, 'connection',
    'A member started one refresh attempt for the current OAuth generation.',
    connectionRefreshStartedDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', connectionId: 'installed_1', profile: 'personal_1',
      attemptId: DIGEST_EXAMPLE, configurationDigest: DIGEST_EXAMPLE,
      generation: 1, expectedSequence: 3, scopes: ['read'] },
  ),
  event(
    OAuthEventType.Started, 'connection',
    'A member recorded a private consent attempt without activating a profile.',
    connectionOAuthStartedDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', connectionId: 'installed_1', profile: 'personal_1',
      attemptId: DIGEST_EXAMPLE, attemptDigest: DIGEST_EXAMPLE, stateDigest: DIGEST_EXAMPLE,
      secretRef: 'secret:attempt_1', uid: 'uid_1', resourceVersion: '1',
      expectedSequence: 0, appendUntil: 1 },
  ),
  event(
    OAuthEventType.ExchangeClaimed, 'connection',
    'One live worker claimed a private consent attempt; no provider send is confirmed.',
    connectionOAuthExchangeClaimedDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', connectionId: 'installed_1', profile: 'personal_1',
      attemptId: DIGEST_EXAMPLE, workerId: 'worker_1', purpose: OAuthExchangePurpose.Consent,
      secretRef: 'secret:exchange_1', uid: 'uid_1', resourceVersion: '1',
      expectedSequence: 1, appendUntil: 1 },
  ),
  event(
    AccountEventType.Created,
    'connection',
    'A person or company saved a staged connection reference; identity may remain unverified.',
    connectionCreatedRecordSchema,
    { userId: 'mem_1', serverId: 'mcp_1', profile: 'default', secretRef: 'secret:1' },
  ),
  event(
    AccountEventType.Refreshed,
    'connection',
    "A command rotated a bearer reference, or a reaction refreshed an OAuth connection.",
    connectionRefreshedRecordSchema,
    { userId: 'mem_1', serverId: 'mcp_1', profile: 'default', secretRef: 'secret:2' },
  ),
  event(
    ProfileEventType.Revoked,
    'connection',
    'An owner revoked a connection. Secret cleanup is separate.',
    connectionRevokedDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', profile: 'default', revokedBy: 'mem_1' },
  ),
  event(
    ProfileEventType.OperationClosed, 'connection',
    'An expired unsaved bearer operation was closed before exact secret cleanup.',
    connectionOperationClosedDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', profile: 'default', operationId: 'operation_1',
      generation: 1, expectedSequence: 0, appendUntil: 1,
      reason: ProfileReason.AppendDeadlinePassed },
  ),
  event(
    ProfileEventType.Disabled,
    'connection',
    'An admin blocked personal connections for one member and server.',
    connectionDisabledDataSchema,
    { userId: 'mem_1', serverId: 'mcp_1', profile: 'default', disabledBy: 'admin_1',
      expectedSequence: 0, reason: ProfileReason.AdminDisabled },
  ),

];
