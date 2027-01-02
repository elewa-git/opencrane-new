# Browser cookie headers

## Reading a request

Import `cookieValues` from `@opencrane/auth-cookies`. Supply the `Cookie` header
or `undefined` and the case-sensitive name. The result is an ordered list of
values. Missing headers and absent names give an empty list.

Split at semicolons and use the first equals sign in each segment. Ignore
segments without an equals sign. Trim the name and value, then call
`decodeURIComponent` on each matching value. If decoding fails, retain the
original trimmed value for the caller to check. [Auth](../sessions/src/session.ts)
validates session contents and expiry.

## Writing a response

`serializeCookie` and `clearCookie` each return one `Set-Cookie` value.
Import `CookieAttributes` from `@opencrane/auth-cookies/types` to pass options.
The caller supplies a name and a value suitable for a header. The code
does no escaping. The default path is `/`. `HttpOnly` and `Secure` apply
unless the corresponding option is explicitly `false`. `SameSite=Lax`
always applies. With no `maxAgeSeconds` the header has no `Max-Age`.

Call `clearCookie` with the same name and path when removing the cookie.
It sends an empty value and `Max-Age=0`. Server chooses the scope, protects
the contents and enforces its own size limit.

## Verification

Check the [independent header examples](test/cookies.test.ts),
[session selection](../sessions/test/session.test.ts),
[sign-in routes](../../../apps/server/test/identity/auth-flow.test.ts)
and [personal OAuth routes](../../../apps/server/test/connections/oauth/personal-oauth-routes.test.ts).
