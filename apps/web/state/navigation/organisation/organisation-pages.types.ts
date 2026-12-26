/** @file Keep organisation page identifiers stable across the menu and route checks. */

/** Use one page ID for route selection, menu highlighting and permission checks. */
export const OrganisationPage = {
  /** Show tasks and recent checks available to this administrator. */
  Overview: 'overview',
  /** Keep membership, groups and shared assistant setup together. */
  People: 'people',
  /** Show model providers and connection checks. */
  Models: 'models',
  /** Review spending decisions and their recorded effects. */
  Spending: 'spending',
  /** Inspect registered tools and their permissions. */
  Integrations: 'integrations',
  /** Offer routines when the member may read their own. */
  Routines: 'routines',
  /** Show authorised changes and the evidence for each one. */
  History: 'history',
} as const;

/** Select an organisation page without relying on its label or address. */
export type OrganisationPage = typeof OrganisationPage[keyof typeof OrganisationPage];
