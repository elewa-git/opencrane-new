# Provider choices

An owner or admin chooses which provider supplies each chat model.

## What it is responsible for

Check the current connections and the caller’s rights before saving a choice.
Show what depends on a connection before anyone retires it.

## Main files

- [providers.ts](providers.ts) checks connection changes and reports readiness.
- [provider-bindings.ts](provider-bindings.ts) saves model choices and checks retries.
- [provider-retirement-preview.ts](provider-retirement-preview.ts) lists affected choices and replacements.

## How it connects

The [server](../../../../../apps/server/README.md) receives requests from an admin.
The [event store](../../../../event-store/README.md) supplies the saved choices.
Only a reference to the provider key belongs in a saved event.

## How to run or test it

Start the [Models test services](../../../README.robot.md#run-and-test) and run
`nice -n 10 npx vitest run apps/server/test/provider-binding-guards.test.ts`
from the repository root.
