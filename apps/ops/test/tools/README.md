# Tool worker checks

Check how a registered tool image is inspected and when a personal tool server can stop.

## What it is responsible for

Exercise the handoff from a saved registration to the scanner. Keep other
people’s Pods running when a stop request names the wrong workload.

## Main files

- [Image queue](../hosted-image-check.test.ts) checks saved evidence and duplicate delivery.
- [Local tools](hosted-image-local-tools.test.ts) checks signatures and software inventories.
- [Kubernetes](mcp-kubernetes.test.ts) checks Pod ownership, command input
  and error handling without a live cluster.
- [Cluster checks](cluster/README.md) test hosted tool admission and network isolation.

## How it connects

The [dispatcher](../../src/dispatcher/README.md) supplies image settings.
[Tools](../../../../libs/tools/catalogue/README.md) records the result and
[Isolation](../../../../libs/isolation/README.md) checks the workload before removal.

## How to run or test it

Use the [Ops test setup](../../README.robot.md) and run
`nice -n 10 npx vitest run apps/ops/test/tools --maxWorkers=1`.
The local image tests need Docker and the reviewed scanner tools.
