# Activity checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Conversation activity](../README.md) › Activity checks

**Following an assistant's work in chat**

Receive a Computer report → **Check its safe details** → Save it to the conversation

A chat can show that an assistant ran a command or was refused a request while keeping
sensitive details out of view. These definitions set out what may remain in the
conversation. They also describe two reports about private replies, one for lost output and
one for a process that exits.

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

### Business logic

- A refused request is recorded with its ID, its kind and the refusal outcome.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test/security-rules.test.ts`.
The [package guide](../README.md) covers the incoming report tests.
