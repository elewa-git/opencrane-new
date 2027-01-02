/** @file Provide a private turn, the affected grants and the changes that stop delivery. */
import { grantStream } from '@opencrane/authz/members';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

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

/** Use Alice’s private Memory scope to check which facts the Computer receives. */
export const scopeId = memoryScopeId('test', 'person', 'alice');

/** Identify the private text that can only appear in an authorised response. */
export const canary = 'Initial personal memory canary';

/** Delay each source of permission independently to exercise the access deadline. */
export const slowAccessSubjects = ['member-alice', grantStream('mcp_server', 'memory'),
  grantStream('memory_read', scopeId)];

/** Exercise every change that invalidates a prepared block before the Computer receives it. */
export const releaseChanges = ['missing', 'directory', 'corrected', 'forgotten', 'removed',
  'closed', 'replacement', 'expired'];

/** Identify the Computer and assistant that receive the initial context. */
export const bridgeContext = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
