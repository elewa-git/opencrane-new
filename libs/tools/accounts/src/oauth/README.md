# OAuth callback

A member must return to the same route that Server used to start sign-in.

## What it is responsible for

Supply the callback path to both route registration and the sign-in check.

## Main files

- [callback-path.ts](callback-path.ts) defines the path where Server expects the reply.

## How it connects

[Server](../../../../../apps/server/src/server.ts) identifies the callback.
The [route](../../../../../apps/server/src/integrations/personal-oauth-routes.ts)
checks the reply against the saved sign-in attempt.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/personal-oauth-routes.test.ts`
from the repository root with the local NATS and PostgreSQL fixtures.
