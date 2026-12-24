import { readDomains, setDomains, type EgressOptions } from '@opencrane/computers-destinations';
import type { FastifyRequest, FastifyReply } from 'fastify';

export async function getDomains(_request: FastifyRequest, reply: FastifyReply,
  options: EgressOptions, memberId: string) {
  return reply.send(await readDomains(options, memberId));
}

export async function saveDomains(request: FastifyRequest, reply: FastifyReply,
  options: EgressOptions, memberId: string) {
  return reply.send(await setDomains(options, memberId, request.body));
}
