/** @file Check the signature on the private budget command independently of the browser session. */
import assert from 'node:assert/strict';

import type { z } from 'zod';

import type { tokenIssuer } from '@opencrane/auth/tokens';
import { sha256Hex } from '@opencrane/events/digest';
import type { budgetCommandSchema } from '@opencrane/protocol-models-budgets';

type Command = z.infer<typeof budgetCommandSchema>;
type Issuer = Awaited<ReturnType<typeof tokenIssuer>>;

const requestHeaders = { 'content-type': 'application/json' };

/** Read a refusal without retaining the private connection for the next test. */
async function expectRefusal(url: string, request: RequestInit): Promise<void>
{
  const response = await fetch(url, request);
  await response.body?.cancel();
  assert.equal(response.status, 403);
}

/** Reject missing credentials and prevent a signed change from authorising another amount. */
export async function checkBudgetAccess(
  commandUrl: string, tokens: Issuer, payload: Command,
): Promise<void>
{
  const target = commandUrl + '/budgets';
  const body = JSON.stringify(payload);
  const unsigned = { method: 'POST', headers: requestHeaders, body };
  await expectRefusal(target, unsigned);

  const commandDigest = sha256Hex(body);
  const claims = { silo: 'test', memberId: 'alice', commandDigest };
  const token = await tokens.budget(claims);
  const headers = { ...requestHeaders, authorization: `Bearer ${token.value}` };
  const changed = { ...payload, ceilingCents: 1 };
  const tampered = { method: 'POST', headers, body: JSON.stringify(changed) };
  await expectRefusal(target, tampered);
}
