# Credential and port helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Test credentials and network ports](../README.md) › Credential and port helpers

These files address the risk that port clashes or partly written credentials cause unrelated
test failures.

## Main files

- [certificates.ts](certificates.ts) — Issue disposable NATS certificates and user identities
- [fixture/budget.ts](fixture/budget.ts) — Create separate identities for spending changes and
  offline restore
- [ports.test.ts](ports.test.ts) — Check that a chosen port stays held until start-up
- [ports.ts](ports.ts) — Reserve or find local ports for test servers

[Test budget identities](fixture/README.md) · [Verification](../README.robot.md#verification)
