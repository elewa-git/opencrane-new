/**
 * @file Let a computer start the turn that opens a side conversation.
 *
 * The request names only the conversation, turn and thread. The assistant and generation come from
 * the computer's signed pass, so it cannot start work for another assistant.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { computerTokenAudience, tokenVerifier, TokenType } from '@opencrane/auth-tokens';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { readBody } from '@opencrane/models-decision-request';
import type { ChildStartHandler, DecisionRouteContext } from './decision-operations.types.ts';

const requestSchema = z.strictObject({
  conversationId: recordIdSchema, turnId: recordIdSchema, threadId: recordIdSchema,
});
const computerSchema = z.object({
  typ: z.literal(TokenType.Computer),
  silo: recordIdSchema,
  assistant: recordIdSchema,
  computer: recordIdSchema,
  generation: z.int().nonnegative(),
});

/** Trust the signed computer pass for the identity and generation of a child start. */
export async function childStartRoute(req: IncomingMessage, res: ServerResponse,
  context: DecisionRouteContext, childStart?: ChildStartHandler)
{
  if (req.url !== '/child-start' || req.method !== 'POST') return false;
  try {
    if (!childStart) throw new Error('Child start unavailable');
    const bearer = z.string().parse(req.headers.authorization);
    if (!bearer.startsWith('Bearer ')) throw new Error('Child start unavailable');
    const { identity, silo } = context;
    const verifier = tokenVerifier(identity.jwks, identity.issuer);
    const claims = await verifier.verify(bearer.slice(7), computerTokenAudience);
    const computer = computerSchema.parse(claims);
    if (computer.silo !== silo)
      throw new Error('Child start unavailable');
    const request = requestSchema.parse(JSON.parse(await readBody(req)));
    const selected = { ...request, assistantId: computer.assistant,
      computerId: computer.computer, generation: computer.generation };
    const admitted = await childStart(selected);
    res.end(JSON.stringify(admitted));
  } catch {
    // Return no private text, saved binding or inner error to a rejected caller.
    res.writeHead(503);
    res.end('{"error":"unavailable"}');
  }
  return true;
}
