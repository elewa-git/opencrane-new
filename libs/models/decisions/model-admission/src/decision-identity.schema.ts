/** @file Read the computer and turn details from credentials that have already been verified. */
import { z } from 'zod';

import { TokenType } from '@opencrane/auth-tokens';
import { legacyTurnSchema, parseTurnToken } from '@opencrane/models-decisions-turn-claims/token';
import type { CheckedDecisionCredentials } from '@opencrane/models-decisions-turn-claims/types';

const id = legacyTurnSchema.shape.assistant;

const generationNumberSchema = z.int();

const generationSchema = generationNumberSchema.nonnegative();

const computerFields = {
  silo: id,
  assistant: id,
  exp: z.int(),
  iat: z.int(),
  typ: z.literal(TokenType.Computer),
  computer: id,
  generation: generationSchema,
};

const computerSchema = z.object(computerFields);

/** Check the verified claims against the gateway's computer and turn requirements. */
export function decisionIdentity(checked: CheckedDecisionCredentials)
{
  const computer = computerSchema.parse(checked.computer);
  const turnToken = parseTurnToken(checked.turn);
  return { computer, turnToken, liveSequence: checked.sequence };
}

/** Hold the verified computer, turn and position used by every later check. */
export type DecisionIdentity = ReturnType<typeof decisionIdentity>;
