/** @file Give credential checks one safe refusal when the evidence fails. */

/** Stop a release without exposing details about the stored account. */
export function refuse(): never {
  throw new Error('Release unavailable');
}
