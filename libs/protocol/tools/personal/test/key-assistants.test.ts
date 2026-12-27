import { expect, it } from 'vitest';
import {
  keyAssistantListSchema, keyAssistantReceiptSchema, pendingKeyAssistantSchema,
} from '../src/personal-connections.ts';

function assistantChoices()
{
  const row = { assistantId: 'team', name: null, canStartSession: true };
  const full = { rows: [{ ...row, private: 'hidden' }] };
  expect(keyAssistantListSchema.parse(full)).toEqual({ rows: [row] });
  const incomplete = { rows: [{ assistantId: 'team' }] };
  expect(keyAssistantListSchema.safeParse(incomplete).success).toBe(false);
  const pending = { changeRef: 'reference' };
  expect(pendingKeyAssistantSchema.parse(pending)).toEqual(pending);
  expect(keyAssistantReceiptSchema.safeParse(pending).success).toBe(false);
  expect(keyAssistantReceiptSchema.safeParse({ ...pending, sequence: 0 }).success).toBe(false);
  const confirmed = { ...pending, sequence: 1 };
  expect(keyAssistantReceiptSchema.parse({ ...confirmed, status: 'selected' })).toEqual(confirmed);
}

it('requires session access information and a positive selection revision', assistantChoices);
