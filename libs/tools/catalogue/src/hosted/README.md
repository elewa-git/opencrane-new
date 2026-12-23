# Hosted tool discovery

An administrator needs the tool list from the running image they approved.

## What it is responsible for

Record the observed start before discovery. Recheck the workload before saving its list.

## Main files

- [hosted-capture.ts](hosted-capture.ts) matches the approved image to the observed run.

## How it connects

The [capture tests](../../../../../apps/server/test/hosted-capture.test.ts)
supply a trusted transport. The [inventory reader](../inventory.ts) checks each
page it returns. Production hosted discovery remains unavailable.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/hosted-capture.test.ts`
from the repository root with the disposable NATS fixture available.
