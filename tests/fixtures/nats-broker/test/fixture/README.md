# Test broker settings

[OpenCrane](../../../../../README.md) › [Shared tests](../../../../README.md) › [Shared test fixtures](../../../README.md) › [Disposable event store for tests](../../README.md) › [Event store fixture and its checks](../README.md) › Test broker settings

Each test starts its own temporary NATS broker so that leftover data cannot affect the result.
The settings choose its clock, whether certificates are shared and whether the EVENTS stream is
created first, because a wrong choice could make a test pass or fail for the wrong reason.

The test helper reads these options and returns a running test server. The EVENTS stream is
ready by then unless the test turns that step off.

[options.types.ts](options.types.ts) — Start options for the temporary broker

[Verification](../../README.robot.md#verification)
