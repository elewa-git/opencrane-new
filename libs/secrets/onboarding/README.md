# Onboarding keys

## What this is

Prepare a member’s onboarding key when they join the organisation.
The survey and welcome steps use this key to protect saved answers, even
when the member has no personal assistant.
The key stays in the installation’s private directory.

## Where it fits

The [Ops worker](../../../apps/ops/src/worker.ts) registers this handler from
[Secrets](../README.md) when the operator configures a personal key directory.
[People](../../people/README.md)
checks current membership in the event log. [Projections](../../projections/README.md)
supplies the key store. [Onboarding](../../agents/personal/onboarding/README.md)
uses it when a member returns to their answers.
[Tool credentials](../main/README.md) have a separate store and lifetime.

```mermaid
flowchart LR
  log["NATS JetStream"] -->|Member joined| ops["Ops worker"]
  ops -->|Handle the saved join| handler["Onboarding key handler"]
  handler -->|Check current role| people["People"]
  people -->|Read member history| log
  handler -->|Prepare once| store["Private onboarding key directory"]
```

## What it is responsible for

- Match the saved event to the member who joined.
- Check the current role before asking the key store to prepare a key.
- Leave an existing key in place when Ops handles the same event again.

## Processes it handles

**A member joins.** The worker prepares their key so private messages can
be encrypted. A new organisation’s first owner follows the same path.

**The worker restarts.** A repeated delivery uses the saved key. If the
member has since left, the worker skips preparation. Replaying a join does
not give the member access again.

**The key is missing.** A replay can create a replacement for a current
member. It cannot recover earlier answers. The packaged installation leaves
this worker off. Server prepares the key on the first save and refuses to
replace a missing key once an answer depends on it.

## How to run or test it

Use a disposable PostgreSQL database in `PG_TEST_URL` and the test NATS
server. Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/secrets-onboarding
nice -n 10 npx vitest run apps/ops/test/onboarding/personal-keys.test.ts
```

Ops supplies the installation’s event store and its private key directory.

```ts
import { personalKeyHandler } from '@opencrane/secrets-onboarding/personal';

const handler = personalKeyHandler(store, keys);
```

## Where to read more

The [source guide](src/README.md) identifies the handler and its callers.
The [registration rules](README.robot.md) describe the optional setting,
the access check and the effect of replay.
