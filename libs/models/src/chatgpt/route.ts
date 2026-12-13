import { chatGptCommandSchema } from '@opencrane/protocol';
import type { Binding } from '@opencrane/authz';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { EventStore } from '@opencrane/event-store';
import { CommandAccessRefused, verifyCommand } from '@opencrane/auth';
import type { JSONWebKeySet } from 'jose';
import type { ChatGptLink } from './link.ts';
import { readBody } from '../decision-request-body.ts';
import { reportFailure } from './diagnostics.ts';
import { activeMember, MemberAccessRefused, readActiveMember } from '../member-authority.ts';

/** Admit personal account commands only for the signed, active member of this silo. */
export async function personalPlanRoute(req: IncomingMessage, res: ServerResponse,
  actor: { store: EventStore; silo: string },
  identity: { jwks: JSONWebKeySet; issuer: string; chatGptLink?: ChatGptLink },
  binding: Binding) {
  res.setHeader('cache-control', 'no-store');
  try {
    const raw: unknown = JSON.parse(await readBody(req));
    const command = chatGptCommandSchema.parse(raw);
    if (binding.silo !== actor.silo) throw new MemberAccessRefused();
    const authorization = req.headers.authorization;
    const { memberId } = await verifyCommand(identity, raw, actor.silo, authorization, 'chatgpt-link');
    await readActiveMember(actor.store, binding, memberId);
    /** Status needs one check. Writes must catch revocation during sign-in or storage. */
    async function fresh() {
      if (command.action === 'status') return;
      await verifyCommand(identity, raw, actor.silo, authorization, 'chatgpt-link');
      await activeMember(actor.store, binding, memberId, { requiredRole: 'member' });
    }
    const result = identity.chatGptLink
      ? await identity.chatGptLink(actor.silo, memberId, command, fresh)
      : { status: 'unavailable' };
    res.end(JSON.stringify(result));
  } catch (error) {
    reportFailure('membership', error);
    res.statusCode = error instanceof MemberAccessRefused || error instanceof CommandAccessRefused
      ? 403 : 503;
    res.end('{"status":"unavailable"}');
  }
}
