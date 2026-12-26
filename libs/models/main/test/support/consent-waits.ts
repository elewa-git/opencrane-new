/** @file List the changes that must stop a consent request while it waits for a service. */

/** Check that access is still valid after each step in private consent. */
export const consentWaits = [
  ['prepare', 'removed'], ['prepare', 'rejoined'], ['prepare', 'disabled'],
  ['prepare', 'policy'], ['prepare', 'configuration'], ['prepare', 'expiry'],
  ['prepare', 'failure'], ['append', 'disabled'], ['append', 'failure'],
  ['append', 'removed'], ['append', 'policy'],
  ['readback', 'failure'], ['read', 'failure'], ['read', 'expiry'], ['read', 'removed'],
  ['read', 'rejoined'], ['read', 'disabled'], ['read', 'configuration'],
  ['read', 'policy'], ['read', 'profile'],
] as const;

/** Change access during each configuration read before consent is released. */
export const consentConfigurationWaits = [
  [2, 'policy'], [3, 'policy'], [2, 'removed'], [3, 'removed'],
  [2, 'disabled'], [3, 'disabled'],
] as const;
