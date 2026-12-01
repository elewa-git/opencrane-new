import { expect, it } from 'vitest';
import { toolDecision } from '../src/mcp.ts';

const tool = { name: 'search', revision: 'a'.repeat(64), reviewed: true,
  costCents: 0 as const, readOnly: true, suggestion: 'allow' as const, mode: 'allow' as const };

function personalBlock() {
  expect(toolDecision(tool, 'block')).toEqual({ outcome: 'deny', reason: 'policy_block' });
}
function personalAsk() {
  expect(toolDecision(tool, 'ask')).toEqual({ outcome: 'ask', reason: 'approval_required' });
}
function adminBlock() {
  const blocked = { ...tool, mode: 'block' as const };
  expect(toolDecision(blocked, 'ask')).toEqual({ outcome: 'deny', reason: 'policy_block' });
}

it('refuses a personally blocked tool', personalBlock);
it('requires approval for a personal Ask choice', personalAsk);
it('keeps an administrator Block above a personal Ask choice', adminBlock);
