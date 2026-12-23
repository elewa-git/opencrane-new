import { expect, it } from 'vitest';
import { toolDecision } from '../src/mcp.ts';

const tool = { name: 'search', revision: 'a'.repeat(64), reviewed: true,
  costCents: 0 as const, readOnly: true, suggestion: 'allow' as const, mode: 'allow' as const };

function personalBlock() {
  const expectedDecision = { outcome: 'deny', reason: 'policy_block' };
  expect(toolDecision(tool, 'block')).toEqual(expectedDecision);
}
function personalAsk() {
  const expectedDecision = { outcome: 'ask', reason: 'approval_required' };
  expect(toolDecision(tool, 'ask')).toEqual(expectedDecision);
}
function adminBlock() {
  const blocked = { ...tool, mode: 'block' as const };
  const expectedDecision = { outcome: 'deny', reason: 'policy_block' };
  expect(toolDecision(blocked, 'ask')).toEqual(expectedDecision);
}

it('refuses a personally blocked tool', personalBlock);
it('requires approval for a personal Ask choice', personalAsk);
it('keeps an administrator Block above a personal Ask choice', adminBlock);

const allowCases = [
  { mode: 'allow', outcome: 'allow' },
  { mode: 'ask', outcome: 'ask' },
  { mode: 'block', outcome: 'deny' },
] as const;

function personalAllow(choice: typeof allowCases[number]) {
  const adminTool = { ...tool, mode: choice.mode };
  expect(toolDecision(adminTool, 'allow').outcome).toBe(choice.outcome);
}

it.each(allowCases)('keeps admin $mode above a personal Allow', personalAllow);
