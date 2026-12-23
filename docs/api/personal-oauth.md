# Personal tool sign-in

Members can connect their own account to a reviewed personal tool server through
OAuth: the provider asks for consent and returns a one-use code. Expired access
refreshes before a chat turn or tool call. Company accounts remain outside this contract.

## Operator settings

The server and models processes read the existing `CONNECTION_CUSTODY_FILE` and
`MCP_OAUTH_CONFIGURATION_FILE`. OAuth settings are keyed by server id. They name
the reviewed installation, policy revision, endpoint digest, issuer, client,
consent and token destinations, scope map and RS256 public verification key.
Missing identity verification or token settings prevent sign-in.
The personal policy revision may name the still-current acknowledged publication after
a failed catalogue check recovers unchanged tools. Real policy edits require new settings.
The configured callback must exactly match the application origin and
`/api/my/tools/oauth/callback`. HTTPS is required, with one local development
exception: an exact HTTP callback on `127.0.0.1` with an explicit port. This exception
never applies to provider requests. Callback URLs cannot contain credentials,
queries or fragments.

Provider destinations pass the existing public-address and HTTPS checks. The token
request uses the checked address, validates TLS and refuses redirects. The server
never fetches an account label or verification key from a provider URL.

## Routes

All replies use `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
Every route requires the signed-in organisation member. Read-only restores hold
the provider callback too, because its GET can exchange a code and save an account. POST also requires the
exact application Origin. Request bodies and queries reject extra fields.

| Route | Behaviour |
| --- | --- |
| `POST /api/my/tools/:serverId/oauth/consent` | Accepts `profileId` and `changeRef`. Checks the member's tool grant and current settings. Saves the consent attempt and returns `consentUrl` and the exact `scopes` to show before leaving. |
| `GET /api/my/tools/oauth/callback` | Accepts only the original state, issuer and code, or a checked `access_denied` cancellation. Exchanges once, verifies signed identity, saves the account and selects it. Redirects to that server in My tools. |
| `GET /api/my/tools/oauth/completion` | Returns `connected` with server and profile ids only when that profile is the current verified choice and access still allows it. Otherwise returns `unknown` or a checked `cancelled`. It never starts or exchanges consent. |
| `POST /api/my/tools/oauth/completion` | Accepts `{}`. Recovers the original saved reply or activation and account choice. It cannot resend a code whose one-use worker claim has gone. |

The browser sends `X-OpenCrane-OAuth-Server` and `X-OpenCrane-OAuth-Profile`
on both completion requests. They must match the server and profile in the
encrypted cookie. A mismatch returns 412 and `unknown` before any recovery or
cancellation result. POST requires both headers. A read-only GET without either
header can still inspect the current cookie. On a failed callback a browser
navigation returns to `/account/tools?signIn=unconfirmed` without any provider
parameters. Other requests keep the original failure status.

The browser handoff uses the existing encrypted cookie format with its own key
purpose. It binds the silo, member, exact sign-in cookie digest, member revision,
server, profile, installed connection, original change and selection revision.
It lasts ten minutes. The provider cannot choose any of these values.
The attempt in the secret store holds state, PKCE verifier and nonce.
A forged or replayed callback cannot create a second account or provider exchange.
A changed sign-in cookie or removed and rejoined membership refuses the old attempt.

A cancelled consent creates no account and does not change an existing choice.
The existing profile Revoke button records local OAuth revocation under the shared
profile lock. Provider revocation remains a separate action at the provider.
New account consent allows only the person's own assistant by default; shared
assistants still require an explicit choice. Current grants and the existing
credential broker remain required for every tool call.

## Refresh and reconnect

Trusted turn preparation and tool-call authorisation call `personalOAuthRefresh` before
starting their short access checks. It refreshes the selected personal OAuth account
within sixty seconds of expiry, including after expiry. Fresh accounts skip renewal
locks. The existing profile lock protects the claim and replacement save. The provider
request runs between these steps, with no database connection held. Competing calls
read the saved attempt or replacement. Only the live claim can send to the provider.

The existing start, claim and save commands record the refresh. Only the original live
claim can send to the provider. Recovery can finish a saved private reply but cannot
send the same refresh token again. A pending or refused refresh makes the account
unavailable, even if its earlier access token has not expired. There is no fallback to
another account. Reads and event replay never refresh tokens. An otherwise current
OAuth account with saved refresh availability awaiting automatic renewal stays Connected.
Consent saves only a boolean indicating whether refresh material was supplied. Accounts
without it, including older records without this evidence, offer Reconnect at expiry.
Status reads distinguish that expected expiry from a pending or refused renewal and grant no credential access.

Access and refresh tokens stay in the existing secret store. Events retain only account
metadata and private object references. The browser receives no token or provider reply.
If setup is incomplete, My tools shows Waiting for setup. The server returns
`setupRequired: true` on the unavailable row and `setup_required` in a chat notice.
A member can still revoke a saved profile. Once setup is available, My tools
shows Needs your attention and Reconnect for an unavailable previous OAuth choice. Reconnect opens the same scope review and consent flow with a new personal
profile. Successful consent selects that account and shows Connected again.

## Browser behaviour and failures

My tools opens the OAuth form when connection settings say `authentication: oauth`.
It shows the destination host and every scope before offering Continue to sign-in.
It explains known identity scopes and Microsoft Graph permissions. Short Graph
names are explained only for the Microsoft sign-in host. The labels describe
the request and cannot verify the provider or confirm access. Blocked
tools add no scopes. A successful return shows Connected and offers Return to chat.
It sends no chat message automatically. Reload checks the original completion.
Cancelled consent shows a plain message and permits a new sign-in.
Reload before provider sign-in restores the reviewed scopes and original consent link.
A consent start refused with HTTP 400, 401 or 403 allows a new attempt. An uncertain
reply keeps Check connection and does not create another attempt.
No provider code or token is kept in browser storage. Session storage holds a pending
marker and, after review, the consent link and scopes until completion or cancellation.
A link from chat can include one validated conversation id. The tab keeps that id with
the random profile id and a ten-minute deadline. Only completion for that server and
profile within the deadline offers the original chat. Other successful sign-ins offer
the workspace. The provider receives no chat id or message text. Opening the chat
checks access again.

Signed-out requests return 401, refused organisation, origin or membership returns
403, malformed input returns 400, and missing dependencies return 503. With membership
services configured, non-members are refused before the OAuth dependency check.
These refusals add no events. Unconfirmed
operations return 409 with a fixed `unknown` status. Logs keep fixed cause labels,
never callback values, provider replies or token material. The labels distinguish callback
state refusal, handoff refusal, exchange failure and identity verification failure.
The internal start, claim, exchange and confirmation results retain their original
cause as a property that JSON serialisation omits. Only the server's fixed diagnostic
labels are logged; the HTTP reply remains `{ status: 'unknown' }`. Signed account subjects
and returned scopes are also checked with the shared credential filter before
confirmation, so a provider cannot copy its token into a public account field.

The local browser provider lives in the server test fixtures. The guarded secondary
stack harness supplies its transport and test account. Production receives no local
provider flag or relaxed outbound transport. Tests use disposable NATS, PostgreSQL,
OpenFGA and a secret-store fixture, and check consent, cancellation, wrong state,
issuer, session, expiry, replay, completion and safe account metadata.
