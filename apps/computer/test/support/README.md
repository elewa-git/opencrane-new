# Computer test helpers

These helpers let tests drive an assistant session or check a computer tool
without repeating the setup in every test.

## What it is responsible for

Set up the test environment, feed it controlled requests and collect the
output for assertions. A test can also start a separate process when it needs
to observe the permissions that process actually has.

## Main files

- [web-gateway.ts](web-gateway.ts) runs a local gateway and a website with a test certificate.
- [session-runner-fixture.ts](session-runner-fixture.ts) sets up the session runner.
- [turn-parser.ts](turn-parser.ts) parses the data for an assistant turn.
- [web-storage.ts](web-storage.ts) checks storage for supervised web requests.
- [document-tools-probe.ts](document-tools-probe.ts) checks the document tools in a separate process.

## How it connects

The [computer tests](../README.md) own the expected outcomes. Keep recorded
Codex messages in [fixtures](../fixtures/README.md) and changes to the
computer's behaviour in [source](../../src/README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/session-runner-outcomes.test.ts
```
