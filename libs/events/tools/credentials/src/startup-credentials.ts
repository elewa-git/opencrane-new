/** @file Check how a hosted tool expects to receive and renew credentials when it starts. */
import { z } from 'zod';

import {
  CredentialDelivery,
  credentialDigestSchema as digest,
  CredentialMaterial,
  CredentialMode,
  CredentialRenewal,
  StartupRefusal,
} from './credential-values.ts';

const maximumCapabilitySeconds = 30;
const maximumOAuthSeconds = 600;
const text = z.string();
const evidenceRef = text.regex(/^evidence:[A-Za-z0-9_-]{1,160}$/u);
const integer = z.int();
const lifetime = integer.positive();
const enforcement = z.boolean();
const materials = z.enum(CredentialMaterial);
const deliveries = z.enum(CredentialDelivery);
const renewals = z.enum(CredentialRenewal);

/** Recognise a saved startup refusal even when later discovery succeeds. */
export const startupRefusalSchema = z.enum(StartupRefusal);

/** Read the declared requirements, including ones the installer must refuse. */
export const hostedCredentialContractSchema = z.strictObject({
  credentialMode: z.enum(CredentialMode),
  materialKind: materials.optional(),
  maxLifetimeSeconds: lifetime.optional(),
  delivery: deliveries.optional(),
  renewal: renewals.optional(),
  upstreamEnforcesExpiry: enforcement.optional(),
  upstreamEnforcesBinding: enforcement.optional(),
  imageDigest: digest.optional(),
  launcherDigest: digest.optional(),
  dependencyDigest: digest.optional(),
  configurationDigest: digest.optional(),
  upstreamBindingDigest: digest.optional(),
  evidenceRef: evidenceRef.optional(),
});

const startupContractFields = {
  credentialMode: z.literal(CredentialMode.ShortLived),
  delivery: z.literal(CredentialDelivery.InMemory),
  upstreamEnforcesExpiry: z.literal(true),
  upstreamEnforcesBinding: z.literal(true),
  imageDigest: digest,
  launcherDigest: digest,
  dependencyDigest: digest,
  configurationDigest: digest,
  upstreamBindingDigest: digest,
  evidenceRef,
};

const capability = z.strictObject({
  ...startupContractFields,
  materialKind: z.literal(CredentialMaterial.Capability),
  maxLifetimeSeconds: lifetime.max(maximumCapabilitySeconds),
  renewal: z.literal(CredentialRenewal.Provider),
});

const oauth = z.strictObject({
  ...startupContractFields,
  materialKind: z.literal(CredentialMaterial.OAuth),
  maxLifetimeSeconds: lifetime.max(maximumOAuthSeconds),
  renewal: z.enum([CredentialRenewal.Provider, CredentialRenewal.Restart]),
});

/** Check lifetime and delivery for review. The installer must still verify the image binding. */
export const startupCredentialContractSchema = z.discriminatedUnion('materialKind', [
  capability,
  oauth,
]);
