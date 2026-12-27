/**
 * @file Confirm that a saved company account still has the exact credential that was verified.
 * The check of a routine's company account relies on this before it trusts the saved record.
 * Missing, expired and mismatched accounts all give the same error, so callers learn nothing
 * private.
 */
import { sha256HexOfJson as accountDigest } from '@opencrane/events-digest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { CompanyConnectionStage } from '@opencrane/secrets-stages/types';
import { foldCompanyConnection } from '@opencrane/tools-credentials-company/bearer';

type Custody = Pick<ReturnType<typeof connectionCustody>, 'recover'>;

/** Return the same error for missing and mismatched private account details. */
function refuse(): never {
  throw new Error('Company profile unavailable');
}

/** Read a saved verified account and check its exact private credential still exists. */
export function readCurrentCompanyProfile(custody: Custody) {
  /** Match the verified company profile to the credential kept by Secrets. */
  async function read(rows: StoredEvent[]) {
    try {
      const profile = foldCompanyConnection(rows);
      const saved = profile.data;
      if (!saved || saved.activation.reason !== 'oauth_confirmed') {
        refuse();
      }
      const activation = saved.activation;
      const account = activation.account;
      if (Date.now() >= account.expiresAt) refuse();
      const stage: CompanyConnectionStage = {
        siloId: saved.siloId, custodianId: saved.custodianId, ownerKind: 'company',
        purpose: 'company', serverId: saved.serverId,
        connectionId: activation.connectionId, profileId: saved.profile,
        generation: activation.generation, endpointDigest: activation.endpointDigest,
        operationId: activation.operationId, expectedSequence: activation.expectedSequence,
        appendUntil: activation.appendUntil,
        registrationRevision: activation.registrationRevision,
        optInRevision: activation.optInRevision,
      };
      const identity = { reference: saved.secretRef.slice('secret:'.length),
        uid: activation.uid, resourceVersion: activation.resourceVersion };
      const result = await custody.recover(stage, identity);
      if (result.status !== 'recovered' || !result.identity ||
          result.identity.reference !== identity.reference ||
          result.identity.uid !== identity.uid ||
          result.identity.resourceVersion !== identity.resourceVersion) {
        refuse();
      }
      return { status: 'verified' as const, siloId: saved.siloId,
        serverId: saved.serverId, profileId: saved.profile, ownerKind: 'company' as const,
        connectionId: activation.connectionId, profileRevision: profile.sequence,
        generation: activation.generation, accountId: account.subject,
        accountDigest: accountDigest(account),
        custodyRecordVersion: result.identity.resourceVersion,
        configurationDigest: activation.configurationDigest,
        scopes: account.scopes, expiresAt: account.expiresAt };
    } catch {
      // Hide custody failures and any private data attached to them.
      refuse();
    }
  }
  return read;
}
