# Cluster fixture and readiness checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Temporary NATS cluster for tests](../README.md) › Cluster fixture and readiness checks

These files address the risk that tests start on an incomplete cluster or lose the details
needed to explain a delay.

## Main files

- [cluster-fixture.ts](cluster-fixture.ts) — Start cluster peers and wait for routes and
  metadata
- [cluster-stream.test.ts](cluster-stream.test.ts) — Check placement retries, preserved
  failures and deadlines
- [cluster-stream.ts](cluster-stream.ts) — Create a stream once the cluster can place it
- [metadata-readiness.test.ts](metadata-readiness.test.ts) — Check peer readiness, leader
  readings and timeout details
- [route-readiness.test.ts](route-readiness.test.ts) — Check complete routes, monitoring
  retries and deadline reports

[Verification](../README.robot.md#verification)
