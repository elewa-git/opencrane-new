# Personal tool keys

A member can connect an account by entering a key for a tool server.

## What it is responsible for

Check permission before verifying the key. Check access again before saving
the reference, in case an admin withdrew the grant during verification or storage.

## Main files

- [Save contract](personal-key-save.types.ts) keeps key material out of the command.
- [personal-key-save.ts](personal-key-save.ts) supplies the checks for the save.

## How it connects

The [Server route](../../../../../apps/server/src/integrations/personal-key-routes.ts)
identifies the signed-in member. [Models](../../../../models/main/src/bearer-identity.ts)
checks identity using the read-only tool that the admin chose.
[Secrets](../../../../secrets/README.md) stores the key. The
[save command](../../../../models/main/src/bearer-connections.ts) records the
verified account and the reference to its key. The member still has to select it.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/connections/credentials/personal-key-turn.test.ts`
from the repository root with local PostgreSQL, NATS and OpenFGA fixtures.
