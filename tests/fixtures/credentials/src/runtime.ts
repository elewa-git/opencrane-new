/** @file Keep account tests independent when they share the same installation. */

let candidateCount = 0;

/** Generate one identifier for a member and its test service in creation order. */
export function nextCandidate()
{
  candidateCount += 1;
  return candidateCount;
}
