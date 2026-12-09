import { expect, it } from 'vitest';
import { grantStream } from '@opencrane/authz';
import { fixture } from './fixture.ts';

async function explainsModelRefusal() {
  const setup = await fixture();
  try {
    const revoked = await setup.append(grantStream('model', 'gpt-6-luna'), 'grant.revoked', {
      resourceType: 'model', resourceId: 'gpt-6-luna', granteeId: 'alice',
      granteeKind: 'member', revokedBy: 'alice',
    });
    await setup.auth.handler.handle(revoked, setup.db);
    const before = structuredClone(setup.actor.state.reservations);
    const result = await setup.call();
    expect(result.status).toBe(403);
    expect(JSON.parse(result.text)).toMatchObject({ reason: 'model_access_refused' });
    expect(setup.actor.state.reservations).toEqual(before);
    expect(setup.received()).toBe(0);
  } finally {
    await setup.close();
  }
}
it('carries a removed model grant through the gateway without reserving or dispatching',
  explainsModelRefusal);
