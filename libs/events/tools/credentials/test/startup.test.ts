/** @file Keep the saved tool credential formats stable when the installer changes. */
import { assert, it } from 'vitest';

import type { StartupCredentialContract } from '../src/credentials.types.ts';
import {
  hostedCredentialContractSchema,
  startupCredentialContractSchema,
} from '../src/startup-credentials.ts';

const digest = 'f'.repeat(64);
const shortLivedStartup = 'startup_short_lived';
const capability = 'startup_capability';
const oauth = 'oauth_access';
const binding = {
  credentialMode: shortLivedStartup,
  delivery: 'memory_ipc',
  upstreamEnforcesExpiry: true,
  upstreamEnforcesBinding: true,
  imageDigest: digest,
  launcherDigest: digest,
  dependencyDigest: digest,
  configurationDigest: digest,
  upstreamBindingDigest: digest,
  evidenceRef: 'evidence:tool',
} as const;

const renewals = [
  { ...binding, materialKind: capability, renewal: 'memory_provider', maxLifetimeSeconds: 30 },
  { ...binding, materialKind: oauth, renewal: 'memory_provider', maxLifetimeSeconds: 600 },
  { ...binding, materialKind: oauth, renewal: 'controlled_restart', maxLifetimeSeconds: 600 },
] as const satisfies readonly StartupCredentialContract[];

/** Require the reviewed duration and reject any credential value in the record. */
function checkLifetime(exact: StartupCredentialContract)
{
  const admitted = startupCredentialContractSchema.parse(exact);
  assert.deepEqual(admitted, exact);
  const tooLong = { ...exact, maxLifetimeSeconds: exact.maxLifetimeSeconds + 1 };
  const rejected = startupCredentialContractSchema.safeParse(tooLong);
  assert.isFalse(rejected.success);
  const extra = { ...exact, token: 'must-not-be-stored' };
  const leaked = startupCredentialContractSchema.safeParse(extra);
  assert.isFalse(leaked.success);
}

const declarations = ['startup_lasting', 'per_call', 'unknown'] as const;

/** Preserve unsupported declarations so Tools can explain why startup was refused. */
function checkRequirement(credentialMode: (typeof declarations)[number])
{
  const requirement = { credentialMode };
  const saved = hostedCredentialContractSchema.parse(requirement);
  assert.deepEqual(saved, requirement);
  const startup = startupCredentialContractSchema.safeParse(saved);
  assert.isFalse(startup.success);
}

it.each(renewals)('checks the lifetime of $materialKind with $renewal', checkLifetime);
it.each(declarations)('keeps %s readable without granting startup', checkRequirement);
