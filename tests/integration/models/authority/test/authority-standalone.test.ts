import { expect, it, vi } from 'vitest';
import { payingGroupAuthority } from '@opencrane/people-access/paying-group';
import { currentAuthority } from '@opencrane/authz-checks/authority';
import { fixture } from '@opencrane/models-runtime-fixture';

const memberSubject = 'member-alice';
const expiredAfterMs = 2_001;

async function refusesStandaloneRevocation()
{
  const setup = await fixture();
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let removed = false;
  async function* removeAfterHistory(...args: Parameters<typeof originalRead>)
  {
    yield* originalRead(...args);
    if (args[0] === memberSubject && !removed) {
      removed = true;
      await setup.append(memberSubject, 'member.removed', {
        memberId: 'alice', removedBy: 'owner',
      });
    }
  }
  const race = vi.spyOn(setup.nats.store, 'readStream');
  race.mockImplementation(removeAfterHistory);
  try {
    const authority = currentAuthority(setup.nats.store, setup.binding,
      'alice', 'assistant', 'conversation', 'model', 'gpt-6-luna');
    const refused = expect(authority).rejects;
    await refused.toThrow('Authority changed');
  } finally {
    race.mockRestore();
    await setup.close();
  }
}
it('refuses standalone authority revoked after its member history was read', refusesStandaloneRevocation, 40_000);

async function refusesStandaloneExpiry()
{
  const setup = await fixture();
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const started = performance.now();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(started);
  let expired = false;
  async function* expireAfterHistory(...args: Parameters<typeof originalRead>)
  {
    yield* originalRead(...args);
    if (args[0] === memberSubject && !expired) {
      expired = true;
      clock.mockReturnValue(started + expiredAfterMs);
    }
  }
  const delay = vi.spyOn(setup.nats.store, 'readStream');
  delay.mockImplementation(expireAfterHistory);
  try {
    const authority = currentAuthority(setup.nats.store, setup.binding,
      'alice', 'assistant', 'conversation', 'model', 'gpt-6-luna');
    const refused = expect(authority).rejects;
    await refused.toThrow('Authority snapshot expired');
  } finally {
    clock.mockRestore();
    delay.mockRestore();
    await setup.close();
  }
}
it('refuses standalone authority after its original two-second deadline', refusesStandaloneExpiry, 40_000);

async function refusesRemovedSiloMember()
{
  const setup = await fixture(2000, 20000, false, 'gpt-6-luna', true);
  try {
    await setup.append(memberSubject, 'member.removed', {
      memberId: 'alice', removedBy: 'admin',
    });
    const authority = payingGroupAuthority(setup.nats.store, 'test',
      'alice', 'sales', { binding: setup.binding });
    const refused = expect(authority).rejects;
    await refused.toThrow('Active silo membership required');
  } finally {
    await setup.close();
  }
}
it('refuses group spending after silo removal while IAM still permits membership', refusesRemovedSiloMember, 40_000);
