# Models Egress Test Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Models Egress Test Fixtures

**Preparing local event histories, relay harnesses and TLS client hello payloads for Computer egress checks**

Egress suites configure a local test scenario with broker and port wiring → **Seeds Computer network access event history and provides TLS client hello data** → Library and integration tests exercise admission, guard, relay and receipt flows

Verifying Computer network access depends on complete authoritative histories and deterministic
handshake frames. Mismatched local setup can hide admission, guard or receipt regressions
before changes ship.

## Where it fits

Models library tests and egress integration suites invoke these helpers during setup. They
receive a local egress harness, relay host configuration and client hello bytes for assertions.

### Business logic

- Egress fixtures build authoritative event history locally so projections and receipts are
  exercised against reproducible Computer network access records.

[Egress fixture helpers](test/README.md) · [Technical guide](README.robot.md)
