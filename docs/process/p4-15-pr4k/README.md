# Personal memory write checks

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Personal memory write checks

**Preparing personal memory changes**

Assistant finds a memory tool → **Assistant makes a test write call** → Receipt or refusal is checked

Before an assistant can be trusted to remember, correct or forget a personal fact, its
requests need testing. This record describes local checks of those three actions using the
assistant's own protocol. Customers do not gain memory writing from this work.

Developers use the recorded calls and receipts to check that the assistant's computer works
with the server's tool definitions.

## What this is

These checks exercise Codex memory writes without enabling them for customers.

## Where it fits

The fixtures use the computer's loader and proxy with the server's tool builders.

```mermaid
flowchart LR
  process["docs/process<br/>engineering records"] -.-> checks["Write checks<br/>native protocol"]
  checks -->|runs| computer["apps/computer<br/>Codex and proxy"]
  checks -.-> server["apps/server<br/>tool builders"]
  computer -->|sends calls| recorder["Local recorder<br/>test receipts"]
```

## What it is responsible for

- Check remember, Correct and Forget calls and receipt delivery.
- Check refused access, cancellation, lost replies and separate sessions.
- Keep native consent confined to tests.

## Processes it handles

Codex opens a temporary thread, discovers one tool and makes a write call through
the proxy. Checks confirm its arguments and the receipt returned to the model.
Refusal cases must hide the receipt and leave another session working.

## How to run or test it

```sh
nice -n 10 npx vitest run apps/computer/test/private-write-call.test.ts --maxWorkers=1
nice -n 10 node --test scripts/ci/fixture-tests.test.mjs
```

## Where to read more

- [Test details and limits](README.robot.md).
- [Computer responsibilities](../../../apps/computer/README.md).
