/** @file Describe the evidence needed to change a saved tool account or check its availability. */
import type { companySelectionFacts } from '@opencrane/tools-credentials-company/selection';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';

/** Read the saved profile or credential evidence that the company selection check accepts. */
export type CompanyProfileReader = NonNullable<Parameters<typeof companySelectionFacts>[4]>;

/** Check a company account against its saved profile and current provider settings. */
export interface SelectionDependencies {
  /** Read the provider settings used to verify the linked account. */
  loadConfiguration?: OAuthConfigurationLoader | undefined;
  /** Check the selected company profile before saving its identity. */
  readCompanyProfile?: CompanyProfileReader | undefined;
}

/** Decide which evidence to check when reporting a personal account’s availability. */
export interface PersonalSelectionRead {
  /** Report that an eligible expired token needs renewal without authorising its use. */
  includeExpiredOAuth?: boolean;
  /** Check the tool grant even if the member has no saved account. */
  requireGrant?: boolean;
  /** Read the provider settings used to verify the linked account. */
  loadConfiguration?: OAuthConfigurationLoader | undefined;
  /** Check whether the account covers this specific tool. */
  toolName?: string | undefined;
}

/** Bind the final personal key check to the authority and catalogue seen before DNS. */
export interface PersonalKeyReview
{
  /** Reject changes to the member or grant streams after this event log position. */
  readonly authorityHead: number;
  /** Require the same MCP registration, discovery, review and publication at release. */
  readonly registrationSequence: number;
}
