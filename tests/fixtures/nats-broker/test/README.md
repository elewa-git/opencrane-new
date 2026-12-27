# Event store fixture and its checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Disposable event store for tests](../README.md) › Event store fixture and its checks

These files address the risk that shared state or a hidden setup failure makes an integration
test misleading.

## Main files

- [append-event.test.ts](append-event.test.ts) — Check saved event fields, sources and refused
  appends
- [fixture/options.types.ts](fixture/options.types.ts) — Define server start-up, certificate
  and clock options
- [fixtures.test.ts](fixtures.test.ts) — Check isolation, separate authorities and stream
  creation failures
- [stored-content.ts](stored-content.ts) — Substitute stored event content for a test
- [testing.ts](testing.ts) — Provide temporary stores, connection controls, event helpers and
  clocks

[Test broker settings](fixture/README.md) · [Verification](../README.robot.md#verification)
