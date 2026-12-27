# Hosted tool capture

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Hosted tools](../README.md) › Hosted tool capture

**Publishing a hosted tool**

Approve the tool image → **Record the tools from one run** → Review the recorded list

## What this is

Two runs of the same image could offer different tools. An administrator therefore needs a
list tied to one checked run. Capture records when that run was observed, asks for its tools
and confirms that the same copy is still running before saving the list.

## Where it fits

Server tests currently supply the trusted connection and a disposable event log. Production
has no hosted discovery connection yet.

In [Tools and accounts](../../../../docs/architecture/areas.md#tools-and-accounts),
this [hosted tool](../README.md) library connects the saved image decision
to the [catalogue agent](../../../agents/catalogue/README.md). The
[Server tests](../../../../apps/server/test/tools/catalogue/review/hosted-capture.test.ts)
supply the trusted connection and a disposable NATS JetStream event log.
Production has no hosted discovery connection yet.

```mermaid
flowchart LR
  test["Server tests<br/>trusted fixture"] -->|observed Pod| capture["Hosted capture<br/>match the run"]
  capture -->|check image decision| catalogue["Catalogue<br/>image decisions"]
  capture -->|request definitions| agent["Catalogue agent<br/>request the list"]
  agent -->|discover and list| transport["Test connection<br/>supply tool descriptions"]
  capture -->|record start and tool list| log["NATS JetStream<br/>saved events"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the same copy still running?"} -->|Yes| yesPath["Save the list if checks remain valid"]
  decision -->|No| noPath["Refuse the list"]
```

- The running image and platform must match a current approval decision.
- The observed start is recorded before any tool definitions are requested.
- The list is saved only if the same copy is still running and its checks remain valid.
- A replacement copy has its list refused and needs its own recorded start before review.
- After a lost reply, a retry can return the saved result without duplicating the list.

## What it is responsible for

- Match the running image and platform to a current decision.
- Record the observed start before requesting definitions.
- Check the Pod again and save the tool list against the same start.
- Recover a saved result after a lost reply without duplicating the list.

## Processes it handles

**A tool starts.** The worker observes an approved Pod. The agent requests
the service description and each page of definitions. If the same Pod is
still running and its checks remain valid, the worker records the result
for [review](../../review/README.md). A retry can return the saved digest.

**A Pod is replaced.** The second observation identifies another Pod.
The worker refuses the list. The replacement needs its own recorded start
before an administrator can review its tools.

## How to run or test it

Run from the repository root with the disposable NATS fixture available.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-hosted-capture
nice -n 10 npx vitest run apps/server/test/tools/catalogue/review/hosted-capture.test.ts
```

Use the checked connection for this Pod throughout the capture.

```ts
import { captureHostedStart } from '@opencrane/tools-hosted-capture';

const result = await captureHostedStart(store, silo, serverId, run, transport);
```

## Where to read more

Read the [source guide](src/README.md), the [capture contract](README.robot.md)
and the [hosted image checks](../../catalogue/src/hosted/README.md).
