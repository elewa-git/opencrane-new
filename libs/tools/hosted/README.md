# Hosted tools

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Hosted tools

**Checking whether a hosted tool image can run**

Register an image → **Check the image and its platform** → Show the administrator the result

A hosted tool runs inside the customer's own silo. Before installing one, the administrator
needs to know whether the exact image they chose passed the required checks.

## What it is responsible for

[Registration](registration/README.md) records the administrator's choice and asks for an
image scan. [Admission](admission/README.md) checks the evidence for that installation.
It can request another scan when the result has expired.

## How it connects

Server accepts the request. The private worker claims the scan, and Ops checks and
saves the result. [Image checks](../images/README.md) and
[instance management](../instances/README.md) have separate owners.

### Business logic

- A result applies only to the registered image and platform.
- Each attempt has one claimant. Losing a reply does not allow a second scan.
- Passing the image checks grants no permission to call a tool.
  Discovery of tools from a running hosted image remains unavailable.

## How to run or test it

Follow the [admission checks](admission/README.md#how-to-run-or-test-it) to check the
decision against a disposable event log.
