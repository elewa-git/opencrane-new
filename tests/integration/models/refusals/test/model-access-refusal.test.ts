import { expect, it } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { fixture } from '@opencrane/models-runtime-fixture';

async function explainsModelRefusal() {
  const setup = await fixture();
  try {
    const revoked = await setup.append(grantStream('model', 'gpt-6-luna'), 'grant.revoked', {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice',
      granteeKind: 'member', revokedBy: 'alice',
    });
    await setup.auth.handler.handle(revoked, setup.db);
    const before = structuredClone(setup.actor.state.reservations);
    const body = { model: 'gpt-6-luna', input: 'Hello', max_output_tokens: 128, stream: true };
    const request = { method: 'POST', headers: setup.headers, body: JSON.stringify(body) };
    const url = `http://127.0.0.1:${setup.options.port}/v1/responses`;
    const response = await fetch(url, request);
    expect(response.status).toBe(403);
    expect(response.headers.get('x-opencrane-decision')).toBe('refused');
    const refusal: unknown = await response.json();
    expect(refusal).toMatchObject({ reason: 'model_access_refused' });
    expect(setup.actor.state.reservations).toEqual(before);
    expect(setup.received()).toBe(0);
  } finally {
    await setup.close();
  }
}
it('carries a removed model grant through the gateway without reserving or dispatching',
  explainsModelRefusal);
