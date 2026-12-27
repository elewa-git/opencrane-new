# Computer registry tests

## What this is

Check how the registry handles computer tasks, desktop refusals and website settings.
A delegated turn lets a Computer run a task for a parent turn. A person can
separately ask to take control of the desktop. An administrator can limit
which websites the computer may visit.

## Where it fits

These [shared tests](../README.md) run in Vitest. The
[event parser](../../../libs/events/main/src/parse.ts) checks who recorded a
delegation. The [registry](../../../libs/events/main/src/registry.ts) selects
the rules for the work, control requests and permitted websites.

```mermaid
flowchart LR
  tests["Computer tests"] -.-> parser["Event parser"]
  tests -.-> registry["Event registry"]
  tests -.-> control["Desktop control checks"]
  parser -.-> registry
  registry -.-> control
  registry -.-> work["Delegation checks"]
  parser -.-> websites["Website rules"]
```

## What it is responsible for

- Keep earlier delegation records readable alongside current ones.
- Reject false claims about the writer, the parent turn or the child task.
- Keep private requests and Computer details out of refusal records.
- Require website changes to name the same administrator and installation as the event.

## Processes it handles

A parent turn delegates work and Server records the child task. The tests check
both the start and the outcome of the task. They also check what a viewer may
learn if a request to control the desktop is refused.

The tests use saved examples in memory. They need no Computer or running service.

## How to run or test it

Run both checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/test-events-computers
nice -n 10 npx vitest run --maxWorkers=1 tests/events/computers/test
```

## Where to read more

- [Test cases](test/README.md) lists the examples in each file.
- [Test contracts](README.robot.md) describes the expected fields and writers.
- [Computer events](../../../libs/events/computers/main/README.md) explains delegated work.
- [Website rules](../../../libs/events/egress/README.md) explain the permitted domains.
- [Desktop control](../../../libs/events/computers/control/README.md) explains refusal records.
