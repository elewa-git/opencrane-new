# OAuth sign-in

A member must return to the same route that Server used to start sign-in.

## What it is responsible for

Supply the callback path to both route registration and the sign-in check.
Record changes to the service’s sign-in settings so a routine cannot use an
account while its settings are changing.

## Main files

- [callback-path.ts](callback-path.ts) defines the path where Server expects the reply.
- [oauth-configuration-change.ts](oauth-configuration-change.ts) records the start and end of an edit.

## How it connects

[Server](../../../../../apps/server/src/server.ts) identifies the callback.
The [route](../../../../../apps/server/src/integrations/personal-oauth-routes.ts)
checks the reply against the saved sign-in attempt.
The [routine check](../../../../../apps/server/src/routine-company-preflight.ts)
refuses an unfinished settings change. The [Event Store](../../../../event-store/README.md)
keeps both records on the tool server’s stream.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/personal-oauth-routes.test.ts`
from the repository root with the local NATS and PostgreSQL fixtures.
Run `nice -n 10 npx vitest run apps/server/test/routine-company-preflight.test.ts`
to check incomplete edits.
