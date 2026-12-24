/** @file Give caller code the exact credential records admitted by the event schemas. */
import type { z } from 'zod';

import type {
  companyCredentialReleaseSchema, credentialReleaseSchema, toolCredentialReleaseSchema,
} from './credential-release.ts';
import type { startupCredentialContractSchema } from './startup-credentials.ts';

/** Describe a short-lived startup capability or OAuth token without its secret value. */
export type StartupCredentialContract = z.infer<typeof startupCredentialContractSchema>;

/** Bind a personal account to one authorised turn, tool and connection. */
export type PersonalCredentialRelease = z.infer<typeof toolCredentialReleaseSchema>;

/** Include the routine and approval evidence for a company account. */
export type CompanyCredentialRelease = z.infer<typeof companyCredentialReleaseSchema>;

/** Allow only a current personal or company release when confirming access. */
export type CredentialRelease = z.infer<typeof credentialReleaseSchema>;
