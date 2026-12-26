/** @file Check a company account, tool policy and current provider settings before selection. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { CompanyProfileStatus } from '@opencrane/events-connections/profiles';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { foldCompanyConnection } from './company-bearer.ts';
import { foldCompanyOptIn } from './company-opt-in-fold.ts';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { oauthConfigurationDigest, oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

const id = recordIdSchema;
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const evidenceSchema = z.strictObject({
  status: z.literal(CompanyProfileStatus.Verified), siloId: id, serverId: id, profileId: id,
  ownerKind: z.literal(ConnectionOwner.Company), connectionId: id, profileRevision: z.int().positive(),
  generation: z.int().positive(), accountDigest: digest, configurationDigest: digest,
  custodyRecordVersion: z.string().min(1).optional(),
  accountId: z.string().min(1).max(300).optional(),
  scopes: z.array(z.string()).max(64), expiresAt: z.int().positive(),
});

/** Keep ownership and status untrusted until the schema confirms a verified company account. */
type ReportedIdentity = {
  /** Require verification before using any reported scopes. */
  status: string;
  /** Reject a personal account even if its profile identifier matches. */
  ownerKind: string;
};

/** The reader supplies the account fields before the schema checks the reported identity. */
type ReportedProfile = Omit<z.input<typeof evidenceSchema>, keyof ReportedIdentity> &
  ReportedIdentity;

/** A missing profile or a history read alone cannot prove the account is ready. */
type ProfileReading = ReportedProfile | ReturnType<typeof foldCompanyConnection> | undefined;

/** Read saved history locally or await proof from the private credential store. */
type ReadProfile = (rows: StoredEvent[]) => ProfileReading | Promise<ProfileReading>;

type Choice = { serverId: string; connectionId: string; profileId: string; profileRevision: number };

/** Return the checked profile and positions only when the selected account can use a tool. */
export async function companySelectionFacts(store: EventStore, silo: string, choice: Choice,
  loadConfiguration?: OAuthConfigurationLoader, readProfile: ReadProfile = foldCompanyConnection) {
  const deadline = performance.now() + 10_000;
  const subject = `connection-company:${choice.serverId}:${choice.profileId}`;
  const rows = await history(store, subject, silo, deadline);
  const evidence = evidenceSchema.safeParse(await readProfile(rows));
  if (!evidence.success || !loadConfiguration) {
    throw new Error('Selection unavailable');
  }
  const account = evidence.data;
  const serverSubject = `mcp-${choice.serverId}`;
  const serverRows = await history(store, serverSubject, silo, deadline);
  // Keep personal as the interactive account mode, even for an explicit company choice.
  const server = connectionServer(serverRows, choice.connectionId);
  const policy = toolPolicyFromRows(serverRows);
  const optInSubject = `connection-company-${choice.serverId}`;
  const choices = await history(store, optInSubject, silo, deadline);
  const installation = { silo, serverId: choice.serverId, connectionId: choice.connectionId,
    registrationRevision: server.registrationRevision ?? 0 };
  const optIn = foldCompanyOptIn(choices, installation);
  const configuration = oauthConfigurationSchema.parse(await loadConfiguration(choice.serverId));
  const configurationDigest = oauthConfigurationDigest(configuration);
  const sequence = rows.at(-1)?.sequence ?? 0;
  const profileMatches = matchesChoice(account, choice, silo, sequence);
  const configurationMatches = matchesConfiguration(configuration, choice, server, policy);
  if (!server.available || !optIn.enabled || !profileMatches || !configurationMatches ||
      configurationDigest !== account.configurationDigest ||
      !hasUsableTool(policy, configuration, account.scopes)) {
    throw new Error('Selection unavailable');
  }
  const loader = loadConfiguration;
  /** Refuse a stale selection if the provider settings have changed since the check. */
  async function configurationCurrent() {
    const current = oauthConfigurationSchema.parse(await loader(choice.serverId));
    return oauthConfigurationDigest(current) === configurationDigest;
  }
  const positions = new Map([[subject, sequence], [serverSubject, server.sequence],
    [optInSubject, optIn.sequence]]);
  const binding = { ownerKind: ConnectionOwner.Company, siloId: silo,
    generation: account.generation, accountDigest: account.accountDigest } as const;
  const expiresAt = Math.min(server.expiresAt, account.expiresAt);
  if (Date.now() >= expiresAt) {
    throw new Error('Selection unavailable');
  }
  const oauth = { profileRevision: sequence, configurationDigest, configurationCurrent };
  return { binding, positions, expiresAt, connectionId: choice.connectionId, available: true,
    accountId: account.accountId, scopes: account.scopes, toolScopes: configuration.toolScopes,
    oauth };
}

/** Compare the provider settings with this server registration and reviewed policy. */
function matchesConfiguration(configuration: z.infer<typeof oauthConfigurationSchema>,
  choice: Choice, server: ReturnType<typeof connectionServer>,
  policy: ReturnType<typeof toolPolicyFromRows>) {
  return configuration.serverId === choice.serverId &&
    configuration.connectionId === choice.connectionId &&
    configuration.endpointDigest === server.endpointDigest &&
    configuration.policyRevision === policy.policyRevision;
}

/** Check the account against the selected installation and the latest profile revision. */
function matchesChoice(account: z.infer<typeof evidenceSchema>, choice: Choice,
  silo: string, sequence: number) {
  return account.siloId === silo && account.serverId === choice.serverId &&
    account.profileId === choice.profileId && account.connectionId === choice.connectionId &&
    account.profileRevision === sequence && sequence === choice.profileRevision;
}

/** Require the protocol scopes and all the scopes of at least one reviewed tool. */
function hasUsableTool(policy: ReturnType<typeof toolPolicyFromRows>,
  configuration: z.infer<typeof oauthConfigurationSchema>, scopes: string[]) {
  for (const scope of configuration.protocolScopes) {
    if (!scopes.includes(scope)) {
      return false;
    }
  }
  for (const tool of policy.tools) {
    const required = configuration.toolScopes[tool.name];
    if (!tool.reviewed || tool.mode === 'block' || !required) {
      continue;
    }
    /** Check each scope against the saved account. */
    function granted(scope: string) {
      return scopes.includes(scope);
    }
    if (required.every(granted)) {
      return true;
    }
  }
  return false;
}
