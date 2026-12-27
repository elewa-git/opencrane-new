# Personal tool keys

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal MCP keys](../README.md) › Personal tool keys

**Connecting a personal tool account**

Member enters a key → **Permission and account are checked** → Member selects the saved account

A member can connect a personal account by entering a key for a tool server. The key must
belong to a confirmed account, and the member must still be allowed to use the tool. Both
are checked before the account is recorded.

## What it is responsible for

Check permission before verifying the key. Check access again before saving
the reference, in case an admin withdrew the grant during verification or storage.

## Main files

- [Diagnostic labels](diagnostic.ts) let Server and Gateway describe failures
  without logging key material or messages received from the tool.
- [Save contract](personal-key-save.types.ts) keeps key material out of the command.
- [personal-key-save.ts](personal-key-save.ts) supplies the checks for the save.

## How it connects

The Server route calls this code with the signed-in member, and Gateway confirms the account
using the read-only tool an admin chose.

The [Server route](../../../../../apps/server/src/integrations/personal/personal-key-routes.ts)
identifies the signed-in member. [Registration](../../registration/src/identity.ts)
reads the saved review. [Gateway](../../../../../apps/agent-gateway/src/credentials/README.md)
verifies the account using the read-only tool that the admin chose.
[Secrets](../../../../secrets/README.md) stores the key. The
[save command](../../../../models/main/src/bearer-connections.ts) records the
verified account and the reference to its key. The member still has to select it.

### Business logic

- Access is checked a second time before the reference is saved, because an admin may
  withdraw it during verification or storage.
- Failure labels leave out key material and any messages received from the tool.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/connections/credentials/personal-key-turn.test.ts`
from the repository root with local PostgreSQL, NATS and OpenFGA fixtures.
