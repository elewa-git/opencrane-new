# Delegated turns and calls

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Delegated turn checks](../README.md) › Delegated turns and calls

Start with the native call check, which brings together the signed turn, the current computer
and the saved delegation.

## Main files

- [descendant-admission.ts](descendant-admission.ts) — Save delegated turns and recheck their
  computer, conversation and payer
- [native-call-check.ts](native-call-check.ts) — Check delegated calls and recover internal
  reservations
- [native-call.types.ts](native-call.types.ts) — Describe the computer, turn and delegation
  details shared by the checks

[Verification](../README.robot.md#verification)
