/** @file Follow a test sign-in and return the location that Server chose after welcome. */

import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { assert, expect } from 'vitest';
import type { AuthConfig } from '@opencrane/auth/config';

/** Carry the original flow cookie through sign-in without following the final redirect. */
export async function loginWithReturnPath(
  app: FastifyInstance,
  auth: AuthConfig,
  returnTo: string,
  headers: Pick<IncomingHttpHeaders, 'accept'> = {},
)
{
  const loginQuery = new URLSearchParams({ returnTo });
  const request = { url: `/auth/login?${loginQuery}` };
  const login = await app.inject(request);
  const loginStatus = expect(login.statusCode);
  loginStatus.toBe(302);
  type LoginCookie = typeof login.cookies[number];

  /** Pick the cookie that identifies the sign-in request for this callback. */
  function isFlow(cookie: LoginCookie)
  {
    return cookie.name === auth.flowCookieName;
  }

  const flow = login.cookies.find(isFlow);
  assert.isDefined(flow);
  const location = login.headers.location;
  if (!location)
    throw new Error('Sign-in did not redirect to the identity provider');
  const settings = { redirect: 'manual' } as const;
  const authorisation = await fetch(location, settings);
  const redirect = authorisation.headers.get('location');
  if (!redirect)
    throw new Error('Identity provider did not return a callback URL');
  const callback = new URL(redirect);
  const callbackRequest = {
    headers,
    url: callback.pathname + callback.search,
    cookies: { [auth.flowCookieName]: flow.value },
  };
  const response = await app.inject(callbackRequest);
  const callbackStatus = expect(response.statusCode);
  callbackStatus.toBe(302);
  return response.headers.location;
}
