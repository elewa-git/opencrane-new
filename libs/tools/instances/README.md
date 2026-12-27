# Hosted tool instances

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Hosted tool instances

**Managing a running hosted tool**

Find the member's tool run → **Check the inspect or stop request** → Stop the matching workload

Each time a hosted tool runs for a member's account, that run is called an instance. Members
may need to see whether their tool is running or ask for it to stop. This area checks those
requests and gives a safe reason when one is refused.

## What it is responsible for

Distinguish a stale command from a run that the caller cannot see. A missing
reference and a reference to another member’s run must look the same.

## Main files

[Results](results/README.md) defines the reasons a checked operation can give
Server when it refuses a request. The [instance operations](main/README.md)
check membership, the saved run and the worker before they act.

## How it connects

Server turns the result into a web reply, Ops handles a saved stop request and Isolation
stops the matching workload.

[Server](../../../apps/server/README.md) translates the result into an HTTP
reply. [Ops](../../../apps/ops/README.md) handles a saved stop request.
Only [Isolation](../../isolation/README.md) can stop the matching workload.

### Business logic

```mermaid
flowchart TD
  decision{"Can the caller access this run?"} -->|Yes| yesPath["Check the request"]
  decision -->|No| noPath["Give the same reply as missing"]
```

- Members may inspect or stop their own runs, and an administrator can request a stop on
  behalf of another member.
- A missing reference and a reference to another member's run look the same to the caller.
- A stale command is reported differently from a run that the caller cannot see.

## How to run or test it

Run the [result and route checks](results/README.md#how-to-run-or-test-it).
The tests use an isolated event log and test identities.
