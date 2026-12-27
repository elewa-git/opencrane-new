# ChatGPT Link and Renewal Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › ChatGPT Link and Renewal Fixtures

**Simulating offline account token issuance, token rotation and encrypted consent inspection for ChatGPT link tests**

Models test creates an isolated offline issuer → **Signs rotated tokens and inspects test consent files** → Suite checks nonces, renewal flow and legacy format

Private chat and renewal code must track fresh nonces, rotate both tokens and read earlier
encrypted consent files accurately. An offline simulated issuer lets developers verify these
behaviours locally while keeping token values out of consent assertions.

## Where it fits

Models library renewal tests and private chat test support call these helpers during setup and
verification. They return isolated issuer sessions, signed account tokens and safe consent
metadata for rotation and grant checks.

### Business logic

- Each simulated issuer stays isolated per test and stores a fresh nonce for every connection.
- Consent inspection checks the private consent identifier and earlier encrypted fields without
  returning either token.

[ChatGPT issuer and grant helpers](test/README.md) · [Technical guide](README.robot.md)
