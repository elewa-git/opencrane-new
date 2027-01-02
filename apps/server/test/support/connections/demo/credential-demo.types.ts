/** @file Declare the two accounts needed to exercise accepted and refused tool credentials. */

/** Give the test provider one permitted account followed by one refused account. */
export type CredentialDemoAccounts = readonly [
  { account: string; key: string; permitted: true },
  { account: string; key: string; permitted: false },
];
