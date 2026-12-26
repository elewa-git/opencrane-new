# Survey, persona and welcome tests

Follow a member from their first saved answer to a completed welcome in the conversation list.

## What it is responsible for

Check that a member can resume setup, recover a lost reply and review the exact text an
assistant would use. Keep saved answers private when membership changes. Confirm that
replaying events preserves the original choice and the time the member approved it.

## Main files

- [HTTP tests](../survey-http.test.ts) exercise the public routes and sign-in redirect.
- [Survey answers](answers.ts) provide a signed-in member and one answer for each step.
- [Examples](examples.ts) keep the expected commands, events and states independent of Server.
- [Reply readers](replies.ts) check the same response contracts as Web and retain extra fields
  for privacy and retry checks.
- [Request and receipt types](receipts.types.ts) identify revisions and describe malformed
  requests that Server must refuse.

## How it connects

The [test Server](../support/onboarding/survey-server.ts) starts temporary NATS, PostgreSQL
and OpenFGA services. It sends commands to the [onboarding routes](../../src/onboarding/README.md).
The [completion worker](../../../../libs/agents/personal/onboarding/README.md)
checks the saved answer before a welcome appears in the conversation list.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/survey-http.test.ts
```
