import { expect, it } from 'vitest';
import { readBudgetSave } from './spending-reads';

const unavailable = { status: 'refused', reason: 'spending_choice_unavailable' };

/** Let a person choose again only when the server rejects the selected payer or assistant. */
async function correctChoice()
{
  const response = Response.json(unavailable, { status: 422 });
  await expect(readBudgetSave(response)).resolves.toEqual({ state: 'choice_unavailable' });
}

/** Keep an ambiguous save unconfirmed even when part of its reply resembles a refusal. */
async function ambiguousSave()
{
  const extra = Response.json({ ...unavailable, scope: 'assistant' }, { status: 422 });
  const wrongReason = Response.json({ ...unavailable, reason: 'membership' }, { status: 422 });
  const failed = Response.json(unavailable, { status: 503 });
  const successful = Response.json(unavailable);
  for (const response of [extra, wrongReason, failed, successful])
    await expect(readBudgetSave(response)).rejects.toThrow();
  expect(failed.bodyUsed).toBe(false);
}

/** A saved limit needs the checked summary, even if the HTTP request succeeded. */
async function checkReturnedCents()
{
  const budget = {
    sequence: 2, defaultPayingGroupId: null, periodStart: null,
    todayCents: 0, monthCents: 0, reservedCents: 0, ceilingCents: 0,
    dailyCeilingCents: 1, ceilings: [],
  };
  const valid = Response.json({ budget, other: 'ignored' });
  const fraction = Response.json({ budget: { ...budget, ceilingCents: 0.5 } });
  await expect(readBudgetSave(valid)).resolves.toEqual({ state: 'confirmed', budget });
  await expect(readBudgetSave(fraction)).rejects.toThrow();
}

it('recognises the exact spending choice refusal on HTTP 422', correctChoice);
it('leaves other replies unconfirmed without implying a correction is safe', ambiguousSave);
it('keeps zero limits and rejects fractional cents', checkReturnedCents);
