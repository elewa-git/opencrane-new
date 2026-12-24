import type { WorkAnswers } from '@opencrane/protocol-agents-survey/types';
import { checkedWorkDescription, sameWorkAnswers } from './survey-work';

function compareSavedGroups() {
  const saved: WorkAnswers = { step: 2, workDescription: 'Teaching', groupIds: ['one', 'two'] };
  expect(sameWorkAnswers(saved, { ...saved, groupIds: ['two', 'one'] })).toBe(true);
  expect(sameWorkAnswers(saved, { ...saved, groupIds: ['one', 'three'] })).toBe(false);
}

function checkUtf8() {
  expect(checkedWorkDescription('  Lessons\tand\nnotes  ')).toBe('Lessons\tand\nnotes');
  expect(checkedWorkDescription('Lessons\ud800')).toBeNull();
  expect(checkedWorkDescription('é'.repeat(2048))).toBe('é'.repeat(2048));
  expect(checkedWorkDescription('é'.repeat(2049))).toBeNull();
}

describe('Survey work answer', () => {
  it('ignores reordered groups but notices changed membership', compareSavedGroups);
  it('rejects damaged or oversized UTF-8 before saving a draft', checkUtf8);
});
