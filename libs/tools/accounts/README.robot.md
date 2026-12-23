# Tool account access

## Account services

[GroupOptions](src/options.ts) extends the [People options](../../people/main/src/membership/groups/options.ts)
with optional key handling, OAuth services and a reader for the current configuration.
[Server](../../../apps/server/src/server.ts) supplies those services.
The options describe dependencies only. They grant no access.

## Personal profiles

[readOwnConnectionList](src/profile-list.ts) returns at most 50 profiles per page.
PostgreSQL supplies the references. A new profile missing from the index stops the page.
Models supplies the saved selection and profile metadata. People checks current
membership once after preparation, including for failed or empty pages.
The [Server route](../../../apps/server/src/integrations/profile-list-route.ts)
returns 403 on refusal, 409 when the member needs to restart paging, and 503 on
dependency failure. The [profile tests](../../../apps/server/test/connection-profile-list.test.ts)
use local NATS, PostgreSQL and OpenFGA.

[personalConnectionMethod](src/personal-connection-setup.ts) checks settings for
that server and connection without contacting the provider. Missing OAuth
settings can allow a key when key storage is available. Broken settings, a
different callback or an unavailable OAuth service cannot trigger a key prompt.
[Server](../../../apps/server/src/integrations/my-tools.ts) uses the same check as
the [chat hints](../../../apps/server/src/chat/personal-connection-needs.ts).

## Personal renewal

[prepareOAuthToolServers](src/prepare-oauth-tool-servers.ts) accepts
the servers, requester id and an optional renewal operation supplied by the caller.
It keeps the original order, logs failures and omits only the affected servers.
The remaining entries still require the normal access checks. Renewal takes
place outside the one-second tool read limit in the server.
See the [bridge tests](../../../apps/server/test/bridge-turn-tools.test.ts).

## Company profiles

[readCurrentCompanyProfile](src/company/company-profile-reader.ts) uses the
[company account history](../../models/main/src/company-bearer.ts) and the
credential reader supplied by [Secrets](../../secrets/main/README.md).
An absent credential or a different account fails with the same message.

## Sign-in settings

[oauthConfigurationFromFile](src/release/oauth-configuration-file.ts) reads the
operator's file for each check. An absent server entry returns `undefined`.
A missing file, unreadable file or invalid configuration reports unavailable.

## OAuth callback

[personalOAuthCallbackPath](src/oauth/callback-path.ts) is the path shared by
[Server](../../../apps/server/src/server.ts), the [OAuth routes](../../../apps/server/src/integrations/personal-oauth-routes.ts)
and the check for an available sign-in method. The path alone cannot validate a callback.
Server still reads the session and the saved handoff.
