/** @file Exercise spending limits through the public route with real member cookies. */
import assert from 'node:assert/strict';

import type { FastifyInstance } from 'fastify';
import { expect } from 'vitest';
import type { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import {
  budgetResponseSchema, type budgetCommandSchema,
} from '@opencrane/protocol-models-budgets';

import { integrationSessionHeaders } from '../tools/integration-session.ts';

type Command = z.infer<typeof budgetCommandSchema>;

const url = '/api/org/models';
const scopes = {
  organisation: 'global',
  group: 'paying_group',
  assistant: 'assistant',
} as const;
const groupId = 'sales';
const assistantId = 'shared-sales';
const owner = 'oidc-alice';
const admin = 'oidc-amina';

/** Keep the same editor session while roles, projections and spending limits change. */
export function budgetEditor(app: FastifyInstance, config: AuthConfig, actor: BudgetActor)
{
  const headers = integrationSessionHeaders(config);
  const origin = new URL(config.redirectUri).origin;

  /** Send a browser request with the origin and content type that protect a normal write. */
  async function save(subject: string, payload: Command): Promise<number>
  {
    const session = { ...headers(subject), origin, 'content-type': 'application/json' };
    const body = JSON.stringify(payload);
    const request = { method: 'POST' as const, url, payload: body, headers: session };
    const response = await app.inject(request);
    return response.statusCode;
  }

  /** Deny unauthorised editors, missing origins and amounts outside integer euro cents. */
  async function checkRefusals(payload: Command): Promise<void>
  {
    for (const subject of ['oidc-bob', 'oidc-mallory'])
      assert.equal(await save(subject, payload), 403);
    const noOrigin = { method: 'POST' as const, url, headers: headers(owner), payload };
    const response = await app.inject(noOrigin);
    assert.equal(response.statusCode, 403);
    for (const ceilingCents of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1])
    {
      const invalid = { ...payload, ceilingCents };
      assert.equal(await save(owner, invalid), 400);
    }
  }

  /** Retry an organisation limit before the administrator adds two narrower limits. */
  async function checkLimits()
  {
    const payload = {
      commandId: 'budget-global',
      expectedSequence: actor.state.sequence,
      scope: scopes.organisation,
      ceilingCents: 30000,
      dailyCeilingCents: 2000,
      defaultPayingGroupId: 'installation-default',
    };
    await checkRefusals(payload);
    assert.equal(await save(owner, payload), 200);
    assert.equal(await save(owner, payload), 200);
    for (const scope of [scopes.group, scopes.assistant] as const)
    {
      const scopeId = scope === scopes.assistant ? assistantId : groupId;
      const command = {
        commandId: `budget-${scope}`, expectedSequence: actor.state.sequence,
        scope, scopeId, ceilingCents: 1000,
      };
      assert.equal(await save(admin, command), 200);
    }
    return payload;
  }

  /** Check the rebuilt view and require exactly one concurrent write to succeed. */
  async function checkReplayAndRace(payload: Command): Promise<void>
  {
    const query = { url, headers: headers(admin) };
    const reply = await app.inject(query);
    const response = budgetResponseSchema.parse(reply.json());
    const ceilings = [
      { scope: scopes.group, scopeId: groupId, ceilingCents: 1000 },
      { scope: scopes.assistant, scopeId: assistantId, ceilingCents: 1000 },
    ];
    const expected = { defaultPayingGroupId: 'installation-default', ceilings };
    const replayed = expect(response.budget);
    replayed.toMatchObject(expected);
    const update = { ...payload, expectedSequence: actor.state.sequence, ceilingCents: 40000 };
    const first = { ...update, commandId: 'first' };
    const second = { ...update, commandId: 'second' };
    const race = await Promise.all([save(owner, first), save(owner, second)]);
    assert.deepEqual(race.sort(), [200, 409]);
  }

  /** Confirm that a saved cookie cannot restore a role that the member has lost. */
  async function checkRevocation(payload: Command): Promise<void>
  {
    const expectedSequence = actor.state.sequence;
    const stale = { ...payload, commandId: 'stale-admin', expectedSequence };
    assert.equal(await save(owner, stale), 403);
  }

  return { checkLimits, checkReplayAndRace, checkRevocation };
}
