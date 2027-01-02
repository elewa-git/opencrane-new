/** @file Bind organisation provider requests to the services that can review and save them. */

import type { ParsedUrlQuery } from 'node:querystring';

import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';

import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';
import type { ProviderVerificationOptions } from '@opencrane/models-chatgpt-client/verification.types';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

/** Look up the signed-in member and verify their authority before changing provider settings. */
export interface ProviderOptions extends GroupOptions, ProviderVerificationOptions
{
  /** Accept new key material only when the installation supplies a private secret store. */
  secrets?: ProviderSecrets;
}

/** Represent the HTTP input before each command or query checks its domain schema. */
export interface ProviderRoute
{
  /** Fastify decodes named path parameters into strings, with no entries on the list route. */
  Params: Record<string, string>;
  /** Keep repeated query values together until the retirement preview checks each position. */
  Querystring: ParsedUrlQuery;
  /** Read the original JSON or text. A request without a body still needs an access check. */
  Body: z.core.util.JSONType | undefined;
}

/** Write the response through Fastify after the common session and origin checks. */
export type ProviderHandler = (
  request: FastifyRequest<ProviderRoute>,
  reply: FastifyReply,
  options: ProviderOptions,
  memberId: string,
) => Promise<void>;
