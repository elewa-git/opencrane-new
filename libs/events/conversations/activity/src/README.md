# Activity checks

These definitions describe the safe details that can remain in a conversation.

## What it is responsible for

Check command activity and native refusals. Define two reports about private replies.
Callers check who may send the report and which turn it belongs to.

## Main files

- [Command activity](command-activity.ts) checks the digest, label, exit code and optional preview.
- [Tool activity](tool-activity.ts) checks tool starts, endings and refused native consent.
- [Native refusals](native-request.ts) checks the request ID, kind and refusal outcome.
- [Private replies](private-reports.ts) describes lost output and a private process exiting.

## How it connects

The [registry](../../../main/src/registry.ts) uses the saved definitions.
The [report names](../../reports/README.md) also work in the Computer without these checks.
[Turn checks](../../turns/src/lifecycle.ts) supply the identifiers for private replies.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test/security-rules.test.ts`.
The [package guide](../README.md) covers the incoming report tests.
