# Provider choices

An owner or admin picks the provider and model for a chat task.

## What it is responsible for

Keep a saved choice with the connection that supplies it. Moving the choice
requires permission on both connections. A retirement preview shows the
affected choices without retiring anything.

## Main files

- [providers.ts](providers.ts) checks connection changes and reports readiness.
- [provider-change.ts](provider-change.ts) finds the saved result if the original reply was lost.
- [provider-bindings.ts](provider-bindings.ts) saves model choices and checks retries.
- [provider-retirement-preview.ts](provider-retirement-preview.ts) lists affected choices and replacements.

## How it connects

The [provider routes](../../../../../../apps/server/src/providers/routes.ts) receive
the admin's request. Models checks the saved settings in the
[event store](../../../../../event-store/README.md), then confirms access before
saving a change. A competing update can invalidate an earlier review.
The [secret store](../../../../../secrets/files/README.md) defines the key reference
that Models accepts. The event contains that reference and never the key.

See the [detailed guide](README.robot.md) for the effect of retiring a provider.

## How to run or test it

Run the [retry checks](../../../test/provider-change.test.ts) without a database or model
account using `nice -n 10 npx vitest run libs/models/main/test/provider-change.test.ts`.

Start the [Models test services](../../../README.robot.md#run-and-test) and run
`nice -n 10 npx vitest run apps/server/test/models/providers/provider-binding-guards.test.ts`
from the repository root. For saved changes and permission checks, run
`nice -n 10 npx vitest run apps/server/test/models/providers/changes/keys.test.ts apps/server/test/models/access/provider-switch-on.test.ts`.
