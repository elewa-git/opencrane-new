/** @file Check signed requests to link an account or confirm a personal plan on the gateway. */
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { JSONWebKeySet } from 'jose';
import { z } from 'zod';

import { CommandAccessRefused, verifyCommand } from '@opencrane/auth/command-capability';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readBody } from '@opencrane/models-decision-request';
import { signedValue } from '@opencrane/models-decision-request/signed-value';
import {
  activeMember, MemberAccessRefused, readActiveMember,
} from '@opencrane/people/member-authority';
import { chatGptCommandSchema } from '@opencrane/protocol/chatgpt';

import { reportFailure } from '../admission/chatgpt/diagnostics.ts';
import type { ChatGptGrants, ChatGptLink } from '../admission/chatgpt/link.ts';
import { chatGptPlanCommandSchema } from '../admission/chatgpt/plan.ts';

const personalCommand = z.union([chatGptCommandSchema, chatGptPlanCommandSchema]);

/** Use one store for all account actions. A link alone cannot authorise a reply. */
export type PersonalPlanOptions =
  | { chatGptLink?: ChatGptLink; chatGptGrants?: never }
  | { chatGptGrants: ChatGptGrants; chatGptLink?: never };

type PersonalPlanService = PersonalPlanOptions & { jwks: JSONWebKeySet; issuer: string };

/** Admit personal account commands only for the signed, active member of this silo. */
export async function personalPlanRoute(req: IncomingMessage, res: ServerResponse,
  actor: { store: EventStore; silo: string }, identity: PersonalPlanService, binding: Binding) {
  const grants = identity.chatGptGrants;
  res.setHeader('cache-control', 'no-store');
  try {
    const body = await readBody(req);
    const raw = signedValue.parse(JSON.parse(body));
    const command = personalCommand.parse(raw);
    if (binding.silo !== actor.silo) throw new MemberAccessRefused();
    const authorization = req.headers.authorization;
    const { memberId } = await verifyCommand(identity, raw, actor.silo, authorization, 'chatgpt-link');
    await readActiveMember(actor.store, binding, memberId);
    if (command.action === 'availability') {
      const plan = await grants?.planAvailability(actor.silo, memberId, command.model);
      res.end(JSON.stringify({ plan: plan ?? null }));
      return;
    }
    /** Status needs one check. Writes must catch revocation during sign-in or storage. */
    async function fresh() {
      if (command.action === 'status') return;
      await verifyCommand(identity, raw, actor.silo, authorization, 'chatgpt-link');
      await activeMember(actor.store, binding, memberId, { requiredRole: 'member' });
    }
    if (command.action === 'confirm') {
      if (!grants) {
        res.statusCode = 503;
        res.end('{"status":"unavailable"}');
        return;
      }
      const { conversationId, turnId, model, offerId } = command;
      const plan = { confirmed: true, silo: actor.silo, memberId, conversationId, turnId, model, offerId };
      const chatGptPlanRef = await grants.confirmPlan(plan, fresh);
      res.end(JSON.stringify({ chatGptPlanRef }));
      return;
    }
    const link = grants?.link ?? identity.chatGptLink;
    const result = link
      ? await link(actor.silo, memberId, command, fresh)
      : { status: 'unavailable' };
    res.end(JSON.stringify(result));
  } catch (error) {
    reportFailure('membership', error);
    res.statusCode = error instanceof MemberAccessRefused || error instanceof CommandAccessRefused
      ? 403 : 503;
    res.end('{"status":"unavailable"}');
  }
}
