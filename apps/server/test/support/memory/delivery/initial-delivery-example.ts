/** @file Supply an independent private turn and the earlier caller-provided readiness claim. */

/** Identify the test member, their Computer and the chat about to receive Memory. */
export const claims = { silo: 'test', requester: 'alice', assistant: 'assistant', computer: 'computer',
  generation: 1, conversation: 'conversation', turn: 'turn', thread: 'thread' };

const runtime = { sourceSha: 'a'.repeat(40), imageDigest: `sha256:${'b'.repeat(64)}`,
  environmentId: 'synthetic-test' };
const qualification = { ...runtime, result: 'PASS', checks: { privateTurns: 'PASS',
  nativeRecall: 'PASS', requesterIsolation: 'PASS', sessionIsolation: 'PASS',
  invalidation: 'PASS', unrelatedActivity: 'PASS', stopReconnect: 'PASS',
  replacementReload: 'PASS', persistence: 'PASS' } };
/** Model an older caller claiming success without the required local checks. */
export const evidence = { runtime, qualification };
