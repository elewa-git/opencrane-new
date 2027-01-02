# ChatGPT issuer and grant helpers

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [ChatGPT Link and Renewal Fixtures](../README.md) › ChatGPT issuer and grant helpers

Offline issuance and safe consent inspection help developers spot broken token rotation, reused
nonces and unreadable legacy grant files.

## Main files

- [chatgpt-grant.ts](chatgpt-grant.ts) — Inspect private consent identifiers without exposing
  tokens and recreate earlier encrypted test formats
- [chatgpt-issuer.ts](chatgpt-issuer.ts) — Run an isolated offline issuer that saves
  per-connection nonces, signs account ID tokens and rotates both tokens

[Verification](../README.robot.md#verification)
