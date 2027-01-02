# Personal credentials

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Connection tests](../README.md) › Personal credentials

**Connecting a personal account**

Submit a personal key → **Check consent and settings** → Use it on a turn

Some tools need a key that belongs to the member. These tests follow the key from the
connection page to a tool call, including the notice for a missing key and the refusal of a
malformed request. A failure could mean that an assistant uses a key without the member's
current consent, or that someone reading settings can retrieve it.

## What it is responsible for

Check the notice for a missing key, refusal of malformed requests and use of the stored
credential on a turn.

## Main files

- [Identity review](personal-key-review.test.ts) checks that a review survives replay and that
  the identity tool is read-only and free.
- [Assistant consent](personal-key-consent.test.ts) checks the account selections on a turn
  before and after a member changes who may use their key.
- [personal-key-notice.test.ts](personal-key-notice.test.ts)
- [Key routes](personal-key-routes.test.ts) check refusal and saved settings. They inspect
  the operations passed to each handler and exercise a submission through Gateway.
  They check both forms with and without a member directory when credentials are
  disabled. Type checks prevent readers from staging or retrieving a key.
- [personal-key-turn.test.ts](personal-key-turn.test.ts)

## How it connects

Integration routes handle each request, while the tests supply sessions, grants and local
tool responses.

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx tsc --noEmit -p apps/server/tsconfig.json
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials
```
