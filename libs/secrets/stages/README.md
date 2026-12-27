# Pending connection credentials

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Pending connection credentials

**Connecting a tool account**

Prepare the account change → **Identify its private copy** → Check the account before use

## What this is

Connecting a tool account can be interrupted after its key has been saved. This package
gives each attempt a stable identity so that a retry finds the same private copy. A later
sign-in can still replace it, even if the provider returns the same key.

## Where it fits

Tool accounts describes the pending change, connection storage uses that description to find
one saved copy, and Models checks the account before releasing a credential.

[Tool accounts](../../tools/accounts/README.md) prepares a description of the
operation, called a stage. [Models](../../models/main/README.md) checks the
account before releasing a credential. [Connection storage](../main/README.md)
uses the stage to find and check one Kubernetes Secret inside the installation.

```mermaid
flowchart LR
  account["Tool accounts"] -->|pending operation| stage["Stage checks"]
  models["Models"] -->|selected account| stage
  store["Connection storage"] -->|check saved copy| stage
  store -->|read one version| secret["Kubernetes Secret"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Saved identity matches?"} -->|Yes| yesPath["Report the save succeeded"]
  decision -->|No| noPath["Do not report success"]
```

- The account, operation and expected event position are checked for each pending change.
- After a lost reply, storage checks the saved identity before reporting success, because a
  matching name alone proves too little.
- Cleanup finds pending copies by their labels and checks the original version again before
  deletion.
- Approver decides whether an agent may use the connection.

## What it is responsible for

- Check the account, operation and expected event position for a pending change.
- Give each attempt or generation a stable name and recovery labels.
- Check that the supplied credential belongs to the recorded operation.

The caller supplies the private bytes for the last check. Only the storage
adapter opens the store. Approver decides whether an agent may use a connection.

## Processes it handles

1. A member connects or replaces a key. Storage checks the stage and derives
   a name for that generation before saving the key.
2. A reply is lost. Storage looks for the same object and checks the saved
   identity before reporting success. A matching name alone proves too little.
3. An operator starts cleanup. The same labels help find pending objects.
   Storage checks the original version again before deletion.

## How to run or test it

Run the type check locally. The recovery tests also need the
[Models test services](../../models/main/README.robot.md#run-and-test).

```sh
nice -n 10 npm run typecheck -w @opencrane/secrets-stages
nice -n 10 npx vitest run tests/integration/models/credential-custody/test/connection-custody.test.ts
```

For example, check a personal change before deriving its recovery reference.
The example uses a synthetic endpoint digest and contains no private key.

```ts
import { nameFor } from '@opencrane/secrets-stages/identity';
import { custodyStageSchema } from '@opencrane/secrets-stages/stage';

const pending = custodyStageSchema.parse({
  siloId: 'example', userId: 'member', serverId: 'calendar',
  connectionId: 'work', profileId: 'personal', purpose: 'personal',
  generation: 1, endpointDigest: 'a'.repeat(64), operationId: 'save',
  expectedSequence: 0, appendUntil: Date.now() + 1_000,
});
const reference = nameFor(pending);
```

## Where to read more

- [Secrets](../README.md) explains how the packages share responsibility.
- [Source guide](src/README.md) maps each check to its implementation.
- [Storage rules](README.robot.md) lists the inputs that must survive an upgrade.
