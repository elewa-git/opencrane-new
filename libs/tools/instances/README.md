# Hosted tool instances

An instance is one run of a hosted tool for a member’s account. A member may
inspect or stop their own run. An administrator can request a stop on behalf
of another member.

## What it is responsible for

Distinguish a stale command from a run that the caller cannot see. A missing
reference and a reference to another member’s run must look the same.

## Main files

[Results](results/README.md) defines the reasons a checked operation can give
Server when it refuses a request. The [instance operations](../catalogue/src/instances/README.md)
check membership, the saved run and the worker before they act.

## How it connects

[Server](../../../apps/server/README.md) translates the result into an HTTP
reply. [Ops](../../../apps/ops/README.md) handles a saved stop request.
Only [Isolation](../../isolation/README.md) can stop the matching workload.

## How to run or test it

Run the [result and route checks](results/README.md#how-to-run-or-test-it).
The tests use an isolated event log and test identities.
