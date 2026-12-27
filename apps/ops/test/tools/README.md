# Tool worker checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Tool worker checks

**Adding a tool to an organisation**

Register a tool image → **Scan it and check the evidence** → Save the checked result

Before an organisation relies on a tool, its packaged image is scanned and the result is
saved. These tests try invented scan evidence, repeated deliveries and stop requests that
name the wrong workload. A failure could mean that false evidence was accepted or that
someone else's running tool could be shut down.

## What it is responsible for

Exercise the handoff from a saved registration to the scanner. Keep other
people’s Pods running when a stop request names the wrong workload.

## Main files

- [Admission](hosted-admission.test.ts) checks who may claim a scan and record its result.
- [Private proof](hosted-admission-proof.test.ts) checks that invented evidence is refused.
- [Image queue](../hosted-image-check.test.ts) checks saved evidence and duplicate delivery.
- [Local tools](hosted-image-local-tools.test.ts) checks signatures and software inventories.
- [Kubernetes](mcp-kubernetes.test.ts) checks Pod ownership, command input
  and error handling without a live cluster.
- [Cluster checks](cluster/README.md) test hosted tool admission and network isolation.

## How it connects

The dispatcher supplies the image settings, and the Ops writer uses the catalogue to check
each scan result before saving it.

The [dispatcher](../../src/dispatcher/README.md) supplies image settings.
The [Ops writer](../../src/dispatcher/images/image-admission-writer.ts)
uses [Catalogue](../../../../libs/tools/catalogue/README.md) to check a result before saving it.
[Isolation](../../../../libs/isolation/README.md) checks the workload before removal.

## How to run or test it

Use the [Ops test setup](../../README.robot.md) and run
`nice -n 10 npx vitest run apps/ops/test/tools --maxWorkers=1`.
The local image tests need Docker and the reviewed scanner tools.
