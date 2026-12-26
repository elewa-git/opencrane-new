# Tool request fixtures

Give tool tests a known caller and controlled service replies.

## What it is responsible for

Set up a signed-in tool request and stand in for publication and provider verification
without a live provider.

## Main files

- [Organisation settings](administration/README.md) start isolated services for each case.
- [Catalogue examples](catalogue-examples.ts) cover reviewed, retired and rejected servers.
- [addon-requests.ts](addon-requests.ts)
- [integration-session.ts](integration-session.ts)
- [publication-fixture.ts](publication-fixture.ts)
- [provider-verification-fixture.ts](provider-verification-fixture.ts)

## How it connects

[Tool tests](../../tools/README.md) use these callers to check which actions are permitted.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/access
```
