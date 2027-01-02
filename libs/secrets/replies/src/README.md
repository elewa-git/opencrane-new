# Custody Reply Parsing

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Private Reply Reader](../README.md) › Custody Reply Parsing

Begin in the single reply reader module, which holds all byte-limit, token decoding and
metadata matching helpers.

## Main files

- [connection-custody-response.ts](connection-custody-response.ts) — Enforce reply byte limits,
  decode base64 tokens, validate payloads and match object metadata

[Verification](../README.robot.md#verification)
