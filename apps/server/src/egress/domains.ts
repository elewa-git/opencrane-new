import { serverEvent } from '@opencrane/event-store';
import { egressDomainsCommandSchema, egressDomainsDataSchema, egressDomainsStateSchema, egressPolicySubject }
  from '@opencrane/events';
import { readEgressDomains } from '@opencrane/isolation';
import { ProviderConflict } from '@opencrane/models';
import { activeMember, readActiveMember } from '@opencrane/people';
import { currentMembership } from '@opencrane/people';
import { ownershipWriteAccess, type Binding } from '@opencrane/authz';
import type { FastifyRequest, FastifyReply } from 'fastify';
import type { EventStore } from '@opencrane/event-store';

export interface EgressOptions { silo: string; store: EventStore; binding: Binding }

function requireSilo(options: EgressOptions) {
  if (options.silo !== options.binding.silo) {
    throw new Error('Wrong silo');
  }
}

export async function readDomains(options: EgressOptions, memberId: string) {
  requireSilo(options);
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const policy = await readEgressDomains(options.store, options.silo, performance.now() + 10_000);
  return egressDomainsStateSchema.parse({ domains: policy.domains, sequence: policy.sequence });
}

export async function setDomains(options: EgressOptions, memberId: string, value: unknown) {
  requireSilo(options);
  const input = egressDomainsCommandSchema.parse(value);
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const deadline = performance.now() + 10_000;
  const current = await readEgressDomains(options.store, options.silo, deadline);
  // Check admin access before replay, then accept only the same caller and saved fields.
  if (current.saved?.event.commandId === input.commandId) {
    const saved = current.saved.event;
    const original = egressDomainsDataSchema.parse(saved.data);
    if (saved.principal?.id !== memberId || original.expectedSequence !== input.expectedSequence ||
        original.domains.length !== input.domains.length) {
      throw new ProviderConflict('Conflict');
    }
    for (let index = 0; index < input.domains.length; index++) {
      if (original.domains[index] !== input.domains[index]) {
        throw new ProviderConflict('Conflict');
      }
    }
    return egressDomainsStateSchema.parse({ domains: current.domains, sequence: current.sequence });
  }
  if (current.sequence !== input.expectedSequence) {
    throw new ProviderConflict('Conflict');
  }
  // Read saved settings first so slow history reads cannot use up the short final access check.
  const membership = await currentMembership(options.store, options.silo, memberId,
    undefined, deadline);
  const fresh = await ownershipWriteAccess(options.store, membership.positions);
  await activeMember(options.store, options.binding, memberId,
    { requiredRole: 'admin', fresh, membership });
  const data = { domains: input.domains, expectedSequence: input.expectedSequence,
    changedBy: memberId };
  const event = serverEvent({ subject: egressPolicySubject(options.silo), silo: options.silo,
    type: 'egress.domains_set', commandId: input.commandId, data,
    principal: { kind: 'human', id: memberId } });
  // Recheck access during the append so losing admin rights cannot save a new setting.
  const command = { event, expectedSequence: input.expectedSequence,
    checkAccess: fresh, deadline: fresh.deadline, historyChecked: true as const };
  const result = await options.store.append(command);
  if (result.status !== 'appended') {
    throw new ProviderConflict('Conflict');
  }
  return { domains: input.domains, sequence: result.sequence };
}

export async function getDomains(_request: FastifyRequest, reply: FastifyReply,
  options: EgressOptions, memberId: string) {
  return reply.send(await readDomains(options, memberId));
}

export async function saveDomains(request: FastifyRequest, reply: FastifyReply,
  options: EgressOptions, memberId: string) {
  return reply.send(await setDomains(options, memberId, request.body));
}
