/** @file Send one private OAuth request to the approved provider on behalf of a worker. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { remoteEndpoint } from '@opencrane/isolation/network/address-policy';
import { exchangeRemote, prepareRemote } from '@opencrane/isolation/network/remote-https';
import {
  RemoteReply, type RemoteNetwork,
} from '@opencrane/isolation/network/remote-https.types';
import type { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';

import { oauthRedirectUri } from './oauth-redirect.ts';

const maximumAddressLength = 2048;
const maximumScopeLength = 4096;
const maximumRequestBytes = 20_000;
const maximumReplyBytes = 8192;
const providerTimeoutMs = 5000;
const exchangeUnavailable = 'OAuth exchange unavailable';
const configurationInvalid = 'OAuth configuration invalid';
const requestTooLarge = 'OAuth request too large';

const authorisationGrant = 'authorization_code';
const refreshGrant = 'refresh_token';
const revocationHints = ['refresh_token', 'access_token'] as const;

const textField = z.string();
const address = textField.max(maximumAddressLength);
const scope = textField.max(maximumScopeLength);
const seconds = z.int();
const expiry = seconds.positive();
const forbidden = z.never();

const tokenConfigurationSchema = z.strictObject({
  tokenEndpoint: address,
  clientId: recordIdSchema,
  redirectUri: address,
});
const revocationConfigurationSchema = z.strictObject({
  revocationEndpoint: address,
  clientId: recordIdSchema,
});
const configurationSchema = z.union([tokenConfigurationSchema, revocationConfigurationSchema]);
const token = textField.regex(/^[\x21-\x7e]{1,4096}$/u);
const consentMaterialSchema = z.strictObject({
  code: token,
  verifier: textField.regex(/^[A-Za-z0-9_-]{43}$/u),
});
const refreshMaterialSchema = z.strictObject({ refreshToken: token });
const materialSchema = z.union([consentMaterialSchema, refreshMaterialSchema]);
const revocationMaterialSchema = z.strictObject({
  revokeToken: token,
  tokenTypeHint: z.enum(revocationHints),
});

// Older saved settings can lack the token endpoint. Require it before approving a send.
type TokenSettings = Pick<
  z.infer<typeof oauthConfigurationSchema>, 'tokenEndpoint' | 'clientId' | 'redirectUri'
>;
type ConfigurationInput = TokenSettings | z.input<typeof revocationConfigurationSchema>;
type Revocation = z.input<typeof revocationMaterialSchema>;
type PrivateMaterial = z.input<typeof materialSchema> | Revocation;

/** Validate the fields used by account checks while leaving other fields in private custody. */
export const oauthProviderReplySchema = z.object({
  access_token: token,
  token_type: textField.regex(/^Bearer$/iu),
  refresh_token: token.optional(),
  expires_in: expiry.optional(),
  scope: scope.optional(),
  id_token: token.optional(),
  error: forbidden.optional(),
});

/** Accept only the configured provider and approved return address. */
function checkedConfiguration(raw: ConfigurationInput)
{
  try
  {
    const configuration = configurationSchema.parse(raw);
    const endpoint = 'revocationEndpoint' in configuration
      ? configuration.revocationEndpoint : configuration.tokenEndpoint;
    if ('redirectUri' in configuration)
      oauthRedirectUri(configuration.redirectUri);
    if (remoteEndpoint(endpoint).href !== endpoint)
      throw new Error(configurationInvalid);
    return configuration;
  }
  catch
  {
    // Settings may include private fields. Keep them out of any failure returned to the worker.
    throw new Error(exchangeUnavailable);
  }
}

/** Configure only from trusted operator settings. Keep this adapter private to the worker. */
export function oauthProviderTransport(
  rawConfiguration: ConfigurationInput, network: RemoteNetwork = {},
)
{
  const configuration = checkedConfiguration(rawConfiguration);
  // Copy settings so later caller mutation cannot redirect a prepared request.
  const configuredNetwork = { ...network };

  /** Use the same deadline for address checks, the final permission check and the response. */
  async function exchange(
    rawMaterial: PrivateMaterial,
    signal: AbortSignal,
    checkCurrent?: () => Promise<void>,
  ): Promise<Buffer>
  {
    const controller = new AbortController();

    /** Abort the request if the provider has not replied in time. */
    function expire()
    {
      controller.abort();
    }

    const timer = setTimeout(expire, providerTimeoutMs);
    try
    {
      const boundedSignal = AbortSignal.any([signal, controller.signal]);
      boundedSignal.throwIfAborted();
      const { parameters, endpoint, replyType } = providerRequest(configuration, rawMaterial);
      const form = new URLSearchParams(parameters);
      const body = form.toString();
      const bytes = Buffer.byteLength(body);
      if (bytes > maximumRequestBytes)
        throw new Error(requestTooLarge);
      const target = await prepareRemote(endpoint, configuredNetwork, boundedSignal);
      await checkCurrent?.();
      boundedSignal.throwIfAborted();
      const headers = {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
        'content-length': bytes,
      };
      const post = { raw: body, headers };
      const checks = { maximumBytes: maximumReplyBytes, replyType };
      const reply = await exchangeRemote(target, post, configuredNetwork, boundedSignal, checks);
      boundedSignal.throwIfAborted();
      if (replyType === RemoteReply.Revocation)
        return Buffer.alloc(0);

      const options = { fatal: true };
      const decoder = new TextDecoder('utf-8', options);
      const text = decoder.decode(reply.data);
      oauthProviderReplySchema.parse(JSON.parse(text));
      // Preserve bytes for private custody. Parsing does not verify an account or activate it.
      return reply.data;
    }
    catch
    {
      // Hide provider bodies, private form values and caller-supplied cancellation reasons.
      throw new Error(exchangeUnavailable);
    }
    finally
    {
      clearTimeout(timer);
      controller.abort();
    }
  }

  // Require a durable claim before invoking this one-request adapter.
  return exchange;
}

/** Keep revocation and token requests on their own endpoints. */
function providerRequest(
  configuration: z.infer<typeof configurationSchema>, raw: PrivateMaterial,
)
{
  if ('revocationEndpoint' in configuration)
  {
    const material = revocationMaterialSchema.parse(raw);
    const parameters = {
      client_id: configuration.clientId,
      token: material.revokeToken,
      token_type_hint: material.tokenTypeHint,
    };
    return {
      endpoint: configuration.revocationEndpoint,
      replyType: RemoteReply.Revocation,
      parameters,
    } as const;
  }

  const material = materialSchema.parse(raw);
  return {
    endpoint: configuration.tokenEndpoint,
    replyType: RemoteReply.Json,
    parameters: grantParameters(configuration, material),
  } as const;
}

/** Send only the fields required for the selected grant. */
function grantParameters(
  configuration: z.infer<typeof tokenConfigurationSchema>,
  material: z.infer<typeof materialSchema>,
)
{
  if ('refreshToken' in material)
  {
    return {
      grant_type: refreshGrant,
      client_id: configuration.clientId,
      refresh_token: material.refreshToken,
    };
  }

  return {
    grant_type: authorisationGrant,
    client_id: configuration.clientId,
    redirect_uri: configuration.redirectUri,
    code: material.code,
    code_verifier: material.verifier,
  };
}
