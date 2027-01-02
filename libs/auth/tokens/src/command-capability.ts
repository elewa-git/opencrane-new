/** @file Match a signed pass to the original command, its audience and its installation. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { JsonDigestInput } from '@opencrane/events-digest/types';
import type { JSONWebKeySet } from 'jose';
import { z } from 'zod';
import { commandAudiences, tokenVerifier } from './tokens.ts';

const claims = z.object({
  typ: z.enum(commandAudiences),
  silo: z.string(),
  memberId: z.string(),
  commandDigest: z.string(),
});

/** Refuse a signed command without saying which part of its pass failed. */
export class CommandAccessRefused extends Error {}

/**
 * Check the original command before schema defaults or field filtering change its digest.
 * Each route supplies its own audience and checks the signed member's current permissions.
 */
export async function verifyCommand(identity: { jwks: JSONWebKeySet; issuer: string },
  raw: JsonDigestInput, silo: string, authorization: string | undefined,
  audience: typeof commandAudiences[number]) {
  try {
    const verifier = tokenVerifier(identity.jwks, identity.issuer);
    const token = authorization?.replace(/^Bearer /u, '') ?? '';
    const checked = claims.parse(await verifier.verify(token, audience));
    const digest = sha256HexOfJson(raw);
    if (checked.typ === audience && checked.silo === silo && checked.commandDigest === digest) {
      return checked;
    }
  } catch {
    // Malformed tokens and mismatched requests must give the caller the same refusal.
  }
  throw new CommandAccessRefused('Invalid command capability');
}
